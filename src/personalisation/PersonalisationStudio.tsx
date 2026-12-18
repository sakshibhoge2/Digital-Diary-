import { useEffect, useId, useRef, useState, type ChangeEvent } from 'react';
import { covers, coverIds, coverLabels, validMetadata, type DiaryMetadata } from '../bookshelf/covers';
import { useDiaryLibrary, type ShelfDiary } from '../context/DiaryLibraryContext';
import { useAuth } from '../hooks/useAuth';
import { useVault } from '../hooks/useVault';
import { ApiError } from '../services/api';
import { fonts, sizes } from '../writing/typography';
import { ribbonColors } from '../memories/memory.types';
import { ambiences, defaultPersonalisation, effects, embossing, environments, paperLayouts, paperThemes, positions, volumeForEffect,
  type Personalisation } from './settings';
import { environmentLoader, environmentThumbnail } from './assets';
import { DiaryAudio } from './DiaryAudio';
import { SignatureEditor } from './Signature';
import { OwnershipPage, StudioPreview } from './Preview';
import { personalisationStore, type PersonalisationDraft } from './storage';
import './personalisation.css';
import '@fontsource/kalam/devanagari-400.css';
import '@fontsource/noto-serif-devanagari/devanagari-400.css';

const sections = ['Cover', 'Personal details', 'Paper', 'Handwriting', 'Desk environment', 'Sounds', 'Signature', 'Ribbon'] as const;
type Section = typeof sections[number];
function Select<T extends string>({ label, value, options, change, disabled }: {
  label: string; value: T; options: readonly T[]; change: (v: T) => void; disabled?: (v: T) => boolean;
}) {
  return <label>{label}<select value={value} onChange={(e) => change(e.target.value as T)}>
    {options.map((v) => <option key={v} value={v} disabled={disabled?.(v)}>{v}{disabled?.(v) ? ' · unavailable' : ''}</option>)}
  </select></label>;
}
function Range({ label, value, min, max, step = 1, change }: {
  label: string; value: number; min: number; max: number; step?: number; change: (n: number) => void;
}) {
  return <label>{label} <output>{value}</output><input type="range" min={min} max={max} step={step}
    value={value} onChange={(e) => change(+e.target.value)} /></label>;
}
function Check({ label, value, change }: { label: string; value: boolean; change: (v: boolean) => void }) {
  return <label className="personal-check"><input type="checkbox" checked={value} onChange={(e) => change(e.target.checked)} />{label}</label>;
}
async function ownershipImage(file: File): Promise<string> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 20 * 1024 * 1024) {
    throw new Error('Choose a JPEG, PNG or WebP image under 20 MB.');
  }
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    if (bitmap.width * bitmap.height > 40_000_000) throw new Error('Image dimensions are too large.');
    const canvas = document.createElement('canvas');
    for (let edge = 512; edge >= 128; edge = Math.floor(edge * .75)) {
      const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext('2d'); if (!ctx) break;
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL('image/webp', .72);
      if (/^data:image\/(webp|jpeg);base64,/.test(data) && data.length <= 190000) {
        canvas.width = canvas.height = 1; return data;
      }
    }
    canvas.width = canvas.height = 1; throw new Error('The photograph could not be resized.');
  } finally { bitmap.close(); }
}
export function PersonalisationStudio({ diary, onClose, onPreview, returnFocus }: {
  diary: ShelfDiary; onClose: () => void; onPreview?: (m: DiaryMetadata | null) => void; returnFocus?: HTMLElement | null;
}) {
  const library = useDiaryLibrary(), { user } = useAuth(), { key } = useVault();
  const initial = diary.metadata!;
  const [model, setModel] = useState<DiaryMetadata>(() => ({ ...initial,
    personalisation: structuredClone(initial.personalisation ?? defaultPersonalisation()) }));
  const [section, setSection] = useState<Section>('Cover');
  const [collapsed, setCollapsed] = useState(false);
  const [draft, setDraft] = useState<PersonalisationDraft | null>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [language, setLanguage] = useState('English');
  const [previewEffect, setPreviewEffect] = useState<typeof effects[number]>('Turning paper');
  const deskGroup = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const audio = useRef(new DiaryAudio());
  const p = model.personalisation!;
  useEffect(() => {
    const element = dialog.current, previous = returnFocus ?? document.activeElement as HTMLElement | null;
    element?.showModal();
    return () => { element?.close(); if (previous?.isConnected) previous.focus(); audio.current.dispose(); onPreview?.(null); };
  }, [onPreview, returnFocus]);
  useEffect(() => {
    let live = true;
    if (key && user) void personalisationStore.get(key, user.id, diary.id).then((value) => { if (live) setDraft(value); }).catch(() => {});
    return () => { live = false; };
  }, [key, user?.id, diary.id]);
  useEffect(() => { onPreview?.(model); }, [model, onPreview]);
  useEffect(() => { audio.current.dispose(); }, [section]);
  function change(part: Partial<Personalisation>) {
    setModel((m) => ({ ...m, personalisation: { ...m.personalisation!, ...part } }));
  }
  const cover = (v: Partial<Personalisation['cover']>) => change({ cover: { ...p.cover, ...v } });
  const ownership = (v: Partial<Personalisation['ownership']>) => change({ ownership: { ...p.ownership, ...v } });
  const paper = (v: Partial<Personalisation['paper']>) => change({ paper: { ...p.paper, ...v } });
  const handwriting = (v: Partial<Personalisation['handwriting']>) => change({ handwriting: { ...p.handwriting, ...v } });
  const sound = (v: Partial<Personalisation['sound']>) => change({ sound: { ...p.sound, ...v } });
  const ribbon = (v: Partial<Personalisation['ribbon']>) => change({ ribbon: { ...p.ribbon, ...v } });
  async function photo(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]; if (!file) return;
    setMessage('Preparing photograph…');
    try { ownership({ image: await ownershipImage(file) }); setMessage(''); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Unable to prepare photograph.'); }
    event.target.value = '';
  }
  async function apply() {
    const clean = { ...model, title: model.title.trim() };
    if (!key || !user || !validMetadata(clean) || new TextEncoder().encode(JSON.stringify(clean)).length > 384 * 1024 - 16) {
      setMessage('Check the title and settings. The encrypted cover must fit within the storage limit.'); return;
    }
    setPending(true); setMessage('');
    let token: string | undefined;
    try {
      token = await personalisationStore.put(key, user.id, diary.id, { revision: diary.revision, metadata: clean });
    } catch { /* An online save can still succeed. */ }
    try {
      await library.update(diary, clean);
      if (token) await personalisationStore.remove(user.id, diary.id, token).catch(() => {});
      onClose();
    } catch (error) {
      if (error instanceof ApiError && ['NETWORK_ERROR', 'SERVICE_UNAVAILABLE', 'DATABASE_UNAVAILABLE'].includes(error.code) && token) {
        setMessage('Saved as an encrypted recovery draft. It will sync when the connection returns.');
      } else if (error instanceof ApiError && error.code === 'REVISION_CONFLICT') {
        library.reload(); setMessage('This diary changed on another device. Your encrypted draft is kept. Reopen the studio to review it.');
      } else setMessage(token ? 'Unable to sync. An encrypted recovery draft is available.' : 'Unable to save or store a recovery draft.');
    } finally { setPending(false); }
  }
  async function previewSound(ambient: boolean) {
    audio.current.dispose();
    await audio.current.activate({ ...p.sound, ambient });
    if (!ambient) await audio.current.play(previewEffect, volumeForEffect(p.sound, previewEffect));
  }
  return <dialog ref={dialog} className={'personal-studio' + (collapsed ? ' personal-studio--collapsed' : '')} aria-labelledby="personal-title"
    onCancel={(e) => { e.preventDefault(); if (!pending) onClose(); }}>
    <header><div><p>Dear Diary stationery</p><h2 id="personal-title">Personalisation studio</h2></div>
      <div className="personal-header-actions">
        <button type="button" aria-label={collapsed ? 'Expand panel' : 'Collapse panel'} aria-expanded={!collapsed}
          onClick={() => {
            const element = dialog.current;
            if (element) {
              element.close();
              if (collapsed) element.showModal();
              else element.show();
            }
            setCollapsed(!collapsed); audio.current.dispose();
          }}>{collapsed ? '＋' : '−'}</button>
        <button type="button" aria-label="Close personalisation" disabled={pending} onClick={onClose}>×</button>
      </div></header>
    <div className="personal-body">
      <aside className="personal-live"><h3>Live preview</h3><StudioPreview metadata={model} />
        {section === 'Personal details' && p.ownership.enabled && <OwnershipPage title={model.title} settings={p} />}
      </aside>
      <div className="personal-form">
        <nav aria-label="Personalisation sections">{sections.map((s) => <button key={s} type="button"
          aria-pressed={section === s} onClick={() => { setSection(s); setMessage(''); }}>{s}</button>)}</nav>
        <fieldset disabled={pending}><legend>{section}</legend>
          {section === 'Cover' && <>
            <label>Diary title<input value={model.title} maxLength={60} onChange={(e) => setModel({ ...model, title: e.target.value })} /></label>
            <div className="personal-covers">{coverIds.map((id) => <label key={id}><input type="radio" name="personal-cover"
              checked={model.cover === id} onChange={() => setModel({ ...model, cover: id })} />
              <img src={covers[id]} alt="" />{coverLabels[id]}</label>)}</div>
            <Select label="Embossing" value={p.cover.embossing} options={embossing} change={(v) => cover({ embossing: v })} />
            <Select label="Text position" value={p.cover.position} options={positions} change={(v) => cover({ position: v })} />
            <label>Subtitle<input value={p.cover.subtitle} maxLength={120} onChange={(e) => cover({ subtitle: e.target.value })} /></label>
          </>}
          {section === 'Personal details' && <>
            <label>Owner name<input value={p.cover.owner} maxLength={100} onChange={(e) => cover({ owner: e.target.value })} /></label>
            <label>Initials<input value={p.cover.initials} maxLength={12} onChange={(e) => cover({ initials: e.target.value })} /></label>
            <Check label="Show ownership page" value={p.ownership.enabled} change={(v) => ownership({ enabled: v })} />
            {(['owner', 'signature', 'quotation', 'date', 'botanical', 'photo'] as const).map((k) =>
              <Check key={k} label={'Show ' + k} value={p.ownership[k]} change={(v) => ownership({ [k]: v })} />)}
            <label>Personal quotation<textarea value={p.ownership.quote} maxLength={300} onChange={(e) => ownership({ quote: e.target.value })} /></label>
            <label>Starting date<input type="date" value={p.ownership.startDate} onChange={(e) => ownership({ startDate: e.target.value })} /></label>
            <label>Ownership photograph<input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => void photo(e)} /></label>
            {p.ownership.image && <button type="button" onClick={() => ownership({ image: undefined })}>Remove photograph</button>}
          </>}
          {section === 'Paper' && <>
            <Select label="Paper texture" value={p.paper.theme} options={paperThemes} change={(v) => paper({ theme: v })} />
            <Select label="Page layout" value={p.paper.layout} options={paperLayouts} change={(v) => paper({ layout: v })} />
            <label>Line colour<input type="color" value={p.paper.lineColour} onChange={(e) => paper({ lineColour: e.target.value })} /></label>
            <Range label="Line spacing" min={24} max={60} value={p.paper.spacing} change={(v) => paper({ spacing: v })} />
            <Range label="Line opacity" min={0} max={75} value={p.paper.opacity} change={(v) => paper({ opacity: v })} />
            <Range label="Page margin" min={5} max={18} value={p.paper.margin} change={(v) => paper({ margin: v })} />
            <Check label="Margin line" value={p.paper.marginLine} change={(v) => paper({ marginLine: v })} />
            <Check label="Page numbering" value={p.paper.numbering} change={(v) => paper({ numbering: v })} />
          </>}
          {section === 'Handwriting' && <>
            <Select label="Default font" value={p.handwriting.font} options={fonts} change={(v) => handwriting({ font: v })} />
            <Select label="Sample language" value={language} options={['English', 'Hindi', 'Marathi']} change={setLanguage} />
            <p className="personal-sample" lang={language === 'Hindi' ? 'hi' : language === 'Marathi' ? 'mr' : 'en'}
              style={{ fontFamily: '"' + p.handwriting.font + '", "Noto Serif Devanagari", serif', fontSize: p.handwriting.size,
                color: p.handwriting.ink, letterSpacing: p.handwriting.letterSpacing, lineHeight: p.handwriting.lineHeight,
                textAlign: p.handwriting.alignment }}>
              {language === 'Hindi' ? 'प्रिय डायरी, आज का दिन सुंदर था।' : language === 'Marathi' ? 'प्रिय रोजनिशी, आजचा दिवस सुंदर होता.' : 'Dear Diary, today was a beautiful day.'}
            </p>
            <label>Ink colour<input type="color" value={p.handwriting.ink} onChange={(e) => handwriting({ ink: e.target.value })} /></label>
            <label>Font size<select value={p.handwriting.size} onChange={(e) => handwriting({ size: +e.target.value })}>
              {sizes.map((n) => <option key={n} value={n}>{n} px</option>)}</select></label>
            <Range label="Letter spacing" min={-1} max={4} step={.5} value={p.handwriting.letterSpacing} change={(v) => handwriting({ letterSpacing: v })} />
            <Range label="Line height" min={1.2} max={2.2} step={.1} value={p.handwriting.lineHeight} change={(v) => handwriting({ lineHeight: v })} />
            <Range label="Paragraph spacing" min={0} max={24} value={p.handwriting.paragraphSpacing} change={(v) => handwriting({ paragraphSpacing: v })} />
            <Select label="Text alignment" value={p.handwriting.alignment} options={['left', 'center', 'right']} change={(v) => handwriting({ alignment: v })} />
            <p>Defaults apply to new entries. Existing rich-text formatting is preserved.</p>
          </>}
          {section === 'Desk environment' && <>
            <div className="desk-options" role="radiogroup" aria-label="Desk">
              {environments.map((v) => {
                const thumbnail = environmentThumbnail(v);
                const available = !!thumbnail && (v === environments[0] || !!environmentLoader(v));
                return <label className="desk-option" key={v}>
                  <input type="radio" name={deskGroup} checked={p.environment === v} disabled={!available}
                    onChange={() => change({ environment: v })} />
                  {thumbnail && <img src={thumbnail} alt="" loading="lazy" decoding="async" />}
                  <span>{v}{!available ? ' · unavailable' : ''}</span>
                </label>;
              })}
            </div>
            <p>Choose a desk to preview it. Apply saves the selection for this diary.</p>
          </>}
          {section === 'Sounds' && <>
            <Check label="Sound effects" value={p.sound.effects} change={(v) => sound({ effects: v })} />
            <Range label="Effects volume" min={0} max={100} value={p.sound.effectsVolume} change={(v) => sound({ effectsVolume: v })} />
            <details><summary>Individual effects</summary>{effects.map((v) => <div className="personal-sound-row" key={v}>
              <Check label={'Mute ' + v} value={!!p.sound.mutedEffects?.includes(v)} change={(muted) => {
                const current = p.sound.mutedEffects || [];
                sound({ mutedEffects: muted ? [...current, v] : current.filter((x) => x !== v) });
              }} />
              <Range label={v + ' volume'} min={0} max={100} value={p.sound.effectVolumes?.[v] ?? 100}
                change={(volume) => sound({ effectVolumes: { ...p.sound.effectVolumes, [v]: volume } })} />
            </div>)}</details>
            <Check label="Writing sounds" value={p.sound.writing} change={(v) => sound({ writing: v })} />
            <Check label="Ambient sound" value={p.sound.ambient} change={(v) => sound({ ambient: v })} />
            <Select label="Ambience" value={p.sound.ambience} options={ambiences} change={(v) => sound({ ambience: v })} />
            <Range label="Ambience volume" min={0} max={100} value={p.sound.ambientVolume} change={(v) => sound({ ambientVolume: v })} />
            <Check label="Mute selected ambience" value={!!p.sound.mutedAmbiences?.includes(p.sound.ambience)} change={(muted) => {
              const current = p.sound.mutedAmbiences || [], selected = p.sound.ambience;
              sound({ mutedAmbiences: muted ? [...current, selected] : current.filter((x) => x !== selected) });
            }} />
            <Range label="Selected ambience volume" min={0} max={100} value={p.sound.ambienceVolumes?.[p.sound.ambience] ?? 100}
              change={(volume) => sound({ ambienceVolumes: { ...p.sound.ambienceVolumes, [p.sound.ambience]: volume } })} />
            <Select label="Effect to preview" value={previewEffect} options={effects} change={setPreviewEffect} />
            <button type="button" onClick={() => void previewSound(false)}>Preview effect</button>
            <button type="button" onClick={() => void previewSound(true)}>Preview ambience</button>
            <button type="button" onClick={() => audio.current.dispose()}>Stop preview</button>
            <p>Audio starts only after you activate it in the diary.</p>
          </>}
          {section === 'Signature' && <SignatureEditor value={p.signature} onChange={(signature) => change({ signature })} />}
          {section === 'Ribbon' && <>
            <Select label="Ribbon colour" value={p.ribbon.colour} options={ribbonColors} change={(v) => ribbon({ colour: v })} />
            <Range label="Ribbon length" min={20} max={80} value={p.ribbon.length} change={(v) => ribbon({ length: v })} />
            <Check label="Gold charm" value={p.ribbon.charm} change={(v) => ribbon({ charm: v })} />
            <Check label="Show initials on bookmark" value={p.ribbon.initials} change={(v) => ribbon({ initials: v })} />
          </>}
        </fieldset>
      </div>
    </div>
    {draft && <div className="personal-message" role="status">An encrypted recovery draft is available.
      <button type="button" onClick={() => { setModel(draft.metadata); setDraft(null); setMessage('Review the recovered settings before applying.'); }}>Review draft</button>
      <button type="button" onClick={() => { if (user) void personalisationStore.remove(user.id, diary.id, draft.token); setDraft(null); }}>Discard draft</button>
    </div>}
    {message && <p className="personal-message" role="status">{message}</p>}
    <footer>
      <button type="button" disabled={pending} onClick={() => { setModel({ title: 'My little world', cover: 'chestnut',
        personalisation: defaultPersonalisation() }); setMessage('Defaults restored in the preview. Apply to save.'); }}>Restore defaults</button>
      <button type="button" disabled={pending} onClick={onClose}>Cancel</button>
      <button type="button" disabled={pending} onClick={() => void apply()}>{pending ? 'Saving…' : 'Apply'}</button>
    </footer>
  </dialog>;
}
