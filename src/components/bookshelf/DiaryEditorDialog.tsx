import { useEffect, useRef, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { coverIds, coverLabels, covers, type CoverId } from '../../bookshelf/covers';
import { useDiaryLibrary, type ShelfDiary } from '../../context/DiaryLibraryContext';
import { ApiError } from '../../services/api';
import { BookTitle } from './DiaryBook';
import { diaryAssets } from '../../assets/images/diaryAssets';
import { useAccountPreferences } from '../../account/PreferencesContext';
import { defaultPersonalisation } from '../../personalisation/settings';

export type EditorMode = 'create' | 'rename' | 'cover';
export function DiaryEditorDialog({ mode, diary, onClose, onCreated, returnFocus }: {
  mode: EditorMode; diary?: ShelfDiary; onClose: () => void; onCreated: (id: string) => void; returnFocus: HTMLElement | null;
}) {
  const library = useDiaryLibrary();
  const { preferences } = useAccountPreferences();
  const dialog = useRef<HTMLDialogElement>(null);
  const [id] = useState(() => crypto.randomUUID());
  const [title, setTitle] = useState(diary?.metadata?.title ?? '');
  const [cover, setCover] = useState<CoverId>(diary?.metadata?.cover ?? preferences.defaultCover);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const element = dialog.current;
    const previous = document.activeElement as HTMLElement | null;
    element?.showModal();
    return () => {
      element?.close();
      if (returnFocus?.isConnected) returnFocus.focus();
      else if (previous?.isConnected) previous.focus();
      else document.querySelector<HTMLElement>('.shelf-row')?.focus();
    };
  }, [returnFocus]);
  async function submit(event: FormEvent) {
    event.preventDefault();
    const clean = title.trim();
    if (!clean || Array.from(clean).length > 60) { setError('Enter a diary name of up to 60 characters.'); return; }
    if (pending) return;
    setPending(true); setError('');
    try {
      if (mode === 'create') {
        const personalisation = defaultPersonalisation();
        personalisation.handwriting.font = preferences.defaultFont;
        personalisation.sound.effects = preferences.sound;
        personalisation.sound.writing = preferences.sound;
        await library.create(id, { title: clean, cover, personalisation }); onCreated(id);
      }
      else if (diary?.metadata) await library.update(diary, { ...diary.metadata, title: clean, cover });
      onClose();
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === 'AbortError') return;
      if (cause instanceof ApiError && (cause.code === 'REVISION_CONFLICT' || cause.code === 'DIARY_EXISTS')) {
        library.reload();
        setError('The shelf changed. Close this window and reopen the diary before trying again.');
      } else setError('Unable to save this diary. Please try again.');
    } finally { setPending(false); }
  }
  const heading = mode === 'create' ? 'Create a new diary' : mode === 'rename' ? 'Rename diary' : 'Change cover';
  return <dialog ref={dialog} className="diary-editor-dialog" aria-labelledby="diary-editor-title"
    style={{ backgroundImage: 'url("' + diaryAssets.paper + '")' }}
    onCancel={(event) => { event.preventDefault(); if (!pending) onClose(); }}>
    <button className="dialog-close" type="button" aria-label="Close" disabled={pending} onClick={onClose}><X size={22} /></button>
    <h2 id="diary-editor-title">{heading}</h2>
    <form onSubmit={submit}>
      <div className="editor-columns">
        <div className="editor-fields">
          <label className="editor-label">Diary name
            <input autoFocus={mode !== 'cover'} autoComplete="off" value={title} onChange={(event) => setTitle(event.target.value)}
              placeholder="My little world" maxLength={120} required disabled={pending || mode === 'cover'} />
          </label>
          {mode !== 'rename' && <fieldset className="cover-options">
            <legend>Choose your cover</legend>
            {coverIds.map((choice) => <label key={choice} className={'cover-option' + (cover === choice ? ' selected' : '')}>
              <input type="radio" name="cover" value={choice} checked={cover === choice}
                onChange={() => setCover(choice)} disabled={pending} />
              <img src={covers[choice]} alt="" /><span>{coverLabels[choice]}</span>
            </label>)}
          </fieldset>}
        </div>
        <div className="editor-preview" aria-label="Live cover preview">
          <div className="preview-cover"><img src={covers[cover]} alt="" />
            <BookTitle title={title.trim() || 'My little world'} cover={cover} width={210} settings={diary?.metadata?.personalisation} /></div>
        </div>
      </div>
      {error && <p className="editor-error" role="alert">{error}</p>}
      <div className="editor-actions">
        <button type="button" onClick={onClose} disabled={pending}>Cancel</button>
        <button type="submit" className="editor-primary" disabled={pending}>{pending ? 'Saving…' : mode === 'create' ? 'Create diary' : 'Save changes'}</button>
      </div>
    </form>
  </dialog>;
}
