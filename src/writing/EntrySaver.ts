import { ApiError } from '../services/api';
import { entryService } from '../services/entryService';
import { drafts } from './drafts';
import { openEntry, sealEntry, validEntry, type EntryDocument, type EncryptedEntry } from './entry';
import type { Ciphertext } from '../crypto/crypto.types';
import { PhotoStore } from '../photos/PhotoStore';

export type SaveState = 'saved' | 'dirty' | 'saving' | 'offline' | 'failed' | 'conflict';
type Pending = { version: number; document: EntryDocument; cipher: Ciphertext };
type Options = { key: CryptoKey; account: string; diary: string; entry: string; revision: number; document: EntryDocument; sourceDraft?: string;
  onSaved?: (document: EntryDocument, revision: number) => void };

// One instance per open entry. A request is retried with the same envelope until its outcome is known.
export class EntrySaver {
  private options: Options;
  private version = 0;
  private savedVersion = 0;
  private pending: Pending | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running: Promise<boolean> | null = null;
  private draftQueue: Promise<void> = Promise.resolve();
  private controller = new AbortController();
  private listeners = new Set<() => void>();
  private state: SaveState = 'saved';
  private localOK = true;
  private problem: 'size' | 'format' | null = null;
  private draftId = crypto.randomUUID();
  readonly photos: PhotoStore;
  constructor(options: Options) {
    this.options = options;
    this.photos = new PhotoStore(options.key, { account: options.account, diary: options.diary, entry: options.entry });
  }
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  snapshot = () => this.state;
  draftSnapshot = () => this.localOK;
  get failureReason() { return this.problem; }
  get dirty() { return this.version !== this.savedVersion; }
  get draftAvailable() { return this.localOK; }
  async hasDraft() { await this.draftQueue; return this.localOK && (this.dirty || !!this.options.sourceDraft); }
  async discardLocal() {
    await this.draftQueue;
    await drafts.remove(this.options.account, this.options.diary, this.options.entry, this.draftId);
    if (this.options.sourceDraft) await drafts.remove(this.options.account, this.options.diary, this.options.entry, this.options.sourceDraft);
  }
  restore(document: EntryDocument, baseRevision: number) {
    this.options.document = document;
    this.version += 1;
    if (baseRevision !== this.options.revision) { this.notify('conflict'); return; }
    // The source draft is already durable. Do not create another copy on mount.
    this.notify('dirty');
    this.timer = setTimeout(() => { void this.save(); }, 1500);
  }
  private notify(state: SaveState) {
    if (this.controller.signal.aborted) return;
    this.state = state;
    this.listeners.forEach((listener) => listener());
  }
  change(document: EntryDocument) {
    if (this.controller.signal.aborted) return;
    this.options.document = document;
    this.problem = null;
    const version = ++this.version;
    if (this.state !== 'conflict') this.notify('dirty');
    const { key, account, diary, entry, revision } = this.options;
    this.draftQueue = this.draftQueue.catch(() => {}).then(async () => {
      if (version !== this.version) return;
      try { await drafts.put(key, account, diary, entry, this.draftId, revision, document); this.localOK = true; }
      catch { this.localOK = false; }
      this.listeners.forEach((listener) => listener());
    });
    clearTimeout(this.timer);
    if (this.state !== 'conflict') this.timer = setTimeout(() => { void this.save(); }, 1500);
  }
  async save(): Promise<boolean> {
    clearTimeout(this.timer);
    if (this.controller.signal.aborted || this.state === 'conflict') return false;
    if (this.running) {
      const ok = await this.running;
      return ok && this.dirty ? this.save() : ok;
    }
    if (!this.dirty) return true;
    const work = this.perform();
    this.running = work;
    try { return await work; }
    finally { if (this.running === work) this.running = null; }
  }
  private async perform(): Promise<boolean> {
    const { key, account, diary, entry } = this.options;
    this.problem = null;
    this.notify('saving');
    try {
      await this.draftQueue;
      if (this.controller.signal.aborted) return false;
      if (!this.pending) {
        const document = this.options.document;
        const version = this.version;
        if (new TextEncoder().encode(JSON.stringify(document)).length > 512 * 1024 - 16) {
          this.problem = 'size'; throw new Error('Entry too large.');
        }
        if (!validEntry(document)) { this.problem = 'format'; throw new Error('Invalid writing document.'); }
        const cipher = await sealEntry(key, account, diary, entry, document);
        this.pending = { version, document, cipher };
      }
      if (this.controller.signal.aborted) return false;
      const pending = this.pending;
      const attachmentIds = pending.document.photos ? [...new Set(pending.document.photos.items.map((p) => p.attachmentId))] : undefined;
      if (attachmentIds?.length) await this.photos.ensureUploaded(attachmentIds);
      let row: EncryptedEntry;
      try {
        row = (this.options.revision === 0
          ? await entryService.create(account, diary, entry, pending.cipher, this.controller.signal, attachmentIds)
          : await entryService.update(account, diary, entry, this.options.revision, pending.cipher, this.controller.signal, attachmentIds)).entry;
      } catch (error) {
        if (!(error instanceof ApiError) || !['ENTRY_EXISTS', 'REVISION_CONFLICT'].includes(error.code)) throw error;
        const remote = (await entryService.get(diary, entry, this.controller.signal)).entry;
        // An earlier request may have committed before its response was lost.
        let identical = remote.iv === pending.cipher.iv && remote.encryptedPayload === pending.cipher.ciphertext;
        if (!identical) {
          // A draft restored after locking may have been encrypted again while
          // the original request was still committing on the server.
          try { identical = JSON.stringify(await openEntry(key, account, diary, remote)) === JSON.stringify(pending.document); }
          catch { /* An unreadable remote version must remain a conflict. */ }
        }
        if (identical) row = remote;
        else { this.notify('conflict'); return false; }
      }
      if (this.controller.signal.aborted) return false;
      this.options.revision = row.revision;
      this.savedVersion = pending.version;
      this.pending = null;
      if (attachmentIds?.length) await this.photos.confirmed(attachmentIds);
      this.options.onSaved?.(pending.document, row.revision);
      if (!this.dirty) {
        await this.draftQueue;
        if (!this.dirty) {
          // Queue removal with draft writes so a newer edit cannot be deleted.
          this.draftQueue = this.draftQueue.then(async () => {
            if (this.dirty) return;
            await drafts.remove(account, diary, entry, this.draftId);
            if (this.options.sourceDraft) {
              await drafts.remove(account, diary, entry, this.options.sourceDraft);
              this.options.sourceDraft = undefined;
            }
          }).catch(() => {});
          await this.draftQueue;
        }
      }
      this.notify(this.dirty ? 'dirty' : 'saved');
      if (this.dirty) { clearTimeout(this.timer); this.timer = setTimeout(() => { void this.save(); }, 0); }
      return true;
    } catch {
      if (!this.controller.signal.aborted) this.notify(navigator.onLine === false ? 'offline' : 'failed');
      return false;
    }
  }
  async keepMine() {
    if (this.state !== 'conflict') return;
    try {
      const remote = (await entryService.get(this.options.diary, this.options.entry, this.controller.signal)).entry;
      this.options.revision = remote.revision;
      this.pending = null;
      this.notify('dirty');
      await this.save();
    } catch { this.notify('conflict'); }
  }
  async serverVersion(): Promise<EntryDocument> {
    const { key, account, diary, entry } = this.options;
    const row = (await entryService.get(diary, entry, this.controller.signal)).entry;
    const document = await openEntry(key, account, diary, row);
    await this.draftQueue;
    await drafts.remove(account, diary, entry, this.draftId);
    if (this.options.sourceDraft) await drafts.remove(account, diary, entry, this.options.sourceDraft);
    this.options = { ...this.options, revision: row.revision, document };
    this.pending = null; this.version = 0; this.savedVersion = 0;
    this.notify('saved');
    return document;
  }
  dispose() {
    clearTimeout(this.timer);
    this.controller.abort();
    this.photos.dispose();
    this.listeners.clear();
    // Already queued local writes may finish, but only ciphertext is stored.
  }
}
