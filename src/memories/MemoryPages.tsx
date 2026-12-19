import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Search, Star } from 'lucide-react';
import { PhotoStore } from '../photos/PhotoStore';
import { hasWriting } from '../writing/entry';
import { useDisplayDate } from '../account/useDisplayDate';
import { useAccountPreferences } from '../account/PreferencesContext';
import { calendarKey, dateParts, daysInMonth, entryText, localCalendarDate, matchesMemorySearch, memorySearchText,
  monthCells, onThisDay, shiftMonth } from './calendar';
import { MemoryIllustration } from './MemoryIllustration';
import { memoryLabel, moods, weather, ribbonColors, type Bookmark, type MemoryMetadata, type RibbonColor } from './memory.types';
import { memoryViews, type MemoryActions, type MemoryEntry, type MemoryNavigation, type MemoryView } from './navigation';
import type { EntryDocument } from '../writing/entry';
import './memories.css';

const viewLabels: Record<MemoryView, string> = {
  writing: 'Write', calendar: 'Calendar', memories: 'Memories', index: 'Index', search: 'Search',
  favourites: 'Favourites', bookmarks: 'Bookmarks', details: 'Details',
};
export function MemoryNavigationBar({ view, onView, disabled }: {
  view: MemoryView; onView: (view: MemoryView) => void; disabled: boolean;
}) {
  return <nav className="memory-nav" aria-label="Diary memory navigation">
    {(['writing', ...memoryViews] as const).map((v) => <button key={v} type="button" disabled={disabled}
      aria-current={view === v ? 'page' : undefined} onClick={() => onView(v)}>{viewLabels[v]}</button>)}
  </nav>;
}
function Thumbnail({ nav, entry }: { nav: MemoryNavigation; entry: MemoryEntry }) {
  const id = entry.document?.photos?.items[0]?.attachmentId;
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!id) return;
    let live = true, objectUrl: string | undefined;
    const store = new PhotoStore(nav.vaultKey, { account: nav.account, diary: nav.diary, entry: entry.id });
    store.load(id, true).then((blob) => {
      if (live) { objectUrl = URL.createObjectURL(blob); setUrl(objectUrl); }
    }).catch(() => {});
    return () => { live = false; store.dispose(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [id, entry.id, nav.vaultKey, nav.account, nav.diary]);
  return url ? <img className="memory-thumbnail" src={url} alt="Photograph from this entry" /> : null;
}
function Preview({ entry, nav, compact = false }: { entry: MemoryEntry; nav: MemoryNavigation; compact?: boolean }) {
  const displayDate = useDisplayDate();
  const doc = entry.document;
  if (!doc) return null;
  const text = entryText(doc.content).trim();
  return <article className={'memory-preview' + (compact ? ' memory-preview--compact' : '')}>
    <Thumbnail nav={nav} entry={entry} />
    <div><p className="memory-date">{displayDate(doc.date)}</p><h3>{doc.title || 'Untitled entry'}</h3>
      {doc.memory?.mood && <span className="memory-stamp-label"><MemoryIllustration mood={doc.memory.mood} />{memoryLabel(doc.memory.mood)}</span>}
      {text && <p className="memory-excerpt">{text.slice(0, compact ? 110 : 300)}{text.length > (compact ? 110 : 300) ? '…' : ''}</p>}
    </div>
    <button type="button" onClick={() => nav.onOpen(entry.id)}>Open entry</button>
  </article>;
}
function CalendarLeaf({ nav, entries, showDay }: { nav: MemoryNavigation; entries: MemoryEntry[]; showDay: () => void }) {
  const displayDate = useDisplayDate(), { preferences } = useAccountPreferences();
  const [y, m, d] = dateParts(nav.date) || dateParts(calendarKey(new Date().getFullYear(), new Date().getMonth() + 1, new Date().getDate()))!;
  const [month, setMonth] = useState<[number, number]>([y, m]);
  const [yearDraft, setYearDraft] = useState(String(y));
  const grid = useRef<HTMLDivElement>(null);
  const focusDate = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!focusDate.current) return;
    grid.current?.querySelector<HTMLButtonElement>('[data-date="' + focusDate.current + '"]')?.focus();
    focusDate.current = null;
  }, [nav.date, month]);
  const [year, currentMonth] = month;
  const monthNames = Array.from({ length: 12 }, (_, i) => new Intl.DateTimeFormat(preferences.language, { month: 'long' }).format(localCalendarDate(2024, i + 1, 1)));
  const weekdays = Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(preferences.language, { weekday: 'short' })
    .format(localCalendarDate(2024, 1, 1 + i + (preferences.weekStart === 'sunday' ? 6 : 0))));
  const dates = new Set(entries.map((e) => e.document?.date).filter(Boolean));
  const memories = onThisDay(entries, nav.date);
  function changeMonth(next: [number, number]) {
    setMonth(next); setYearDraft(String(next[0]));
    if (next[0] !== y || next[1] !== m) {
      const last = monthCells(...next).filter((day): day is number => day !== null).at(-1) || 1;
      nav.onDate(calendarKey(...next, Math.min(d, last)));
    }
  }
  function commitYear() {
    const n = Number(yearDraft);
    if (Number.isInteger(n) && n >= 1 && n <= 9999) changeMonth([n, currentMonth]);
    else setYearDraft(String(year));
  }
  function moveDay(event: React.KeyboardEvent<HTMLButtonElement>, day: number) {
    const deltas: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    const delta = deltas[event.key];
    let next: Date;
    if (delta !== undefined) next = localCalendarDate(year, currentMonth, day + delta);
    else if (event.key === 'Home' || event.key === 'End') {
      const weekday = (localCalendarDate(year, currentMonth, day).getDay() + (preferences.weekStart === 'monday' ? 6 : 0)) % 7;
      next = localCalendarDate(year, currentMonth, day + (event.key === 'Home' ? -weekday : 6 - weekday));
    } else if (event.key === 'PageUp' || event.key === 'PageDown') {
      const [ny, nm] = shiftMonth(year, currentMonth, event.key === 'PageUp' ? -1 : 1);
      next = localCalendarDate(ny, nm, Math.min(day, daysInMonth(ny, nm)));
    } else return;
    event.preventDefault();
    if (next.getFullYear() < 1 || next.getFullYear() > 9999) return;
    const date = calendarKey(next.getFullYear(), next.getMonth() + 1, next.getDate());
    focusDate.current = date;
    setMonth([next.getFullYear(), next.getMonth() + 1]); setYearDraft(String(next.getFullYear())); nav.onDate(date);
  }
  return <>
    <h2>Calendar</h2>
    <div className="calendar-controls">
      <button type="button" aria-label="Previous month" onClick={() => changeMonth(shiftMonth(year, currentMonth, -1))}><ChevronLeft size={19} /></button>
      <select aria-label="Month" value={currentMonth} onChange={(e) => changeMonth([year, Number(e.target.value)])}>
        {monthNames.map((name, i) => <option key={name} value={i + 1}>{name}</option>)}
      </select>
      <input aria-label="Year" type="number" min="1" max="9999" value={yearDraft} onChange={(e) => setYearDraft(e.target.value)}
        onBlur={commitYear} onKeyDown={(e) => { if (e.key === 'Enter') { commitYear(); e.currentTarget.blur(); } }} />
      <button type="button" aria-label="Next month" onClick={() => changeMonth(shiftMonth(year, currentMonth, 1))}><ChevronRight size={19} /></button>
    </div>
    <div className="calendar-grid" ref={grid}>
      {weekdays.map((day, i) => <span className="calendar-weekday" key={i}>{day}</span>)}
      {monthCells(year, currentMonth, preferences.weekStart).map((day, i) => {
        if (!day) return <span key={'blank' + i} />;
        const date = calendarKey(year, currentMonth, day), selected = y === year && m === currentMonth && d === day;
        const matches = entries.filter((e) => e.document?.date === date);
        return <button type="button" key={date} className={'calendar-day' + (selected ? ' calendar-day--selected' : '')}
          data-date={date} tabIndex={selected ? 0 : -1}
          aria-label={displayDate(date) + (matches.length ? ', ' + matches.length + ' entries' : '')} aria-pressed={selected}
          onKeyDown={(e) => moveDay(e, day)}
          onClick={() => { nav.onDate(date); showDay(); }}>
          {day}<span className="calendar-dots" aria-hidden="true">{matches.slice(0, 4).map((e) =>
            <i key={e.id} className={'mood-dot mood-dot--' + (e.document?.memory?.mood || 'unmarked')} />)}</span>
        </button>;
      })}
    </div>
    <button className="ink-link" type="button" onClick={() => {
      const now = new Date(), next = [now.getFullYear(), now.getMonth() + 1] as [number, number];
      changeMonth(next); nav.onDate(calendarKey(...next, now.getDate()));
    }}>Jump to today</button>
    <section className="calendar-memory-summary"><h3>On this day</h3>
      {memories.length ? memories.slice(0, 2).map((e) => <Preview key={e.id} entry={e} nav={nav} compact />) :
        <p>No earlier memories for this date.</p>}
      {!!memories.length && <button type="button" className="ink-link" onClick={() => nav.onView('memories')}>View memories</button>}
    </section>
  </>;
}
function BookmarkEditor({ bookmark, actions }: { bookmark: Bookmark; actions: MemoryActions }) {
  const [name, setName] = useState(bookmark.name);
  useEffect(() => setName(bookmark.name), [bookmark.name]);
  function saveName() {
    const clean = name.trim().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 80);
    if (clean && clean !== bookmark.name) actions.updateBookmark(bookmark.id, { name: clean });
    else setName(bookmark.name);
  }
  return <div className="bookmark-editor">
    <span className={'ribbon-swatch ribbon--' + bookmark.color} aria-hidden="true" />
    <input aria-label="Bookmark name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} onBlur={saveName}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
    <select aria-label="Ribbon colour" value={bookmark.color} onChange={(e) => actions.updateBookmark(bookmark.id, { color: e.target.value as RibbonColor })}>
      {ribbonColors.map((c) => <option key={c} value={c}>{memoryLabel(c)}</option>)}
    </select>
    <button type="button" onClick={() => actions.removeBookmark(bookmark.id)}>Remove</button>
  </div>;
}
function Details({ doc, actions, page, visible, defaultRibbon }: { doc: EntryDocument; actions: MemoryActions; page: number; visible: number; defaultRibbon?: RibbonColor }) {
  const memory: MemoryMetadata = doc.memory || { version: 1 };
  const [name, setName] = useState(''), [color, setColor] = useState<RibbonColor>(defaultRibbon ?? 'burgundy'), [slot, setSlot] = useState(0);
  return <>
    <h2>Memory details</h2>
    <h3>How did you feel?</h3>
    <div className="stamp-options">
      {moods.map((m) => <button type="button" key={m} aria-pressed={memory.mood === m}
        onClick={() => actions.update({ ...memory, mood: memory.mood === m ? undefined : m })}>
        <MemoryIllustration mood={m} /><span>{memoryLabel(m)}</span></button>)}
    </div>
    <button className="ink-link" type="button" disabled={!memory.mood} onClick={() => actions.update({ ...memory, mood: undefined })}>Remove mood</button>
    <h3>Weather</h3>
    <div className="stamp-options">
      {weather.map((w) => <button type="button" key={w} aria-pressed={memory.weather === w}
        onClick={() => actions.update({ ...memory, weather: memory.weather === w ? undefined : w })}>
        <MemoryIllustration weather={w} /><span>{memoryLabel(w)}</span></button>)}
    </div>
    <button className="ink-link" type="button" disabled={!memory.weather} onClick={() => actions.update({ ...memory, weather: undefined })}>Remove weather</button>
    <hr />
    <button className="favourite-toggle" type="button" aria-pressed={!!memory.favourite}
      onClick={() => actions.update({ ...memory, favourite: !memory.favourite })}>
      <Star size={22} fill={memory.favourite ? '#bb8732' : 'none'} /> {memory.favourite ? 'Favourite memory' : 'Mark as favourite'}</button>
    <h3>Ribbon bookmarks</h3>
    <form className="bookmark-form" onSubmit={(e) => {
      e.preventDefault(); if (name.trim()) { actions.addBookmark(name.trim(), color, slot); setName(''); }
    }}>
      <input aria-label="New bookmark name" placeholder="Bookmark name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} required />
      <select aria-label="New ribbon colour" value={color} onChange={(e) => setColor(e.target.value as RibbonColor)}>
        {ribbonColors.map((c) => <option key={c} value={c}>{memoryLabel(c)}</option>)}
      </select>
      <select aria-label="Bookmark page" value={slot} onChange={(e) => setSlot(Number(e.target.value))}>
        {Array.from({ length: visible }, (_, i) => <option key={i} value={i}>Page {page * visible + i + 1}</option>)}
      </select>
      <button type="submit" disabled={!name.trim() || (memory.bookmarks?.length || 0) >= 100}>Add ribbon</button>
    </form>
    {(memory.bookmarks || []).map((b) => <BookmarkEditor key={b.id} bookmark={b} actions={actions} />)}
  </>;
}
export function MemoryPages({ nav, document, actions, spread, visible, defaultRibbon }: {
  nav: MemoryNavigation; document: EntryDocument; actions: MemoryActions; spread: number; visible: number;
  defaultRibbon?: RibbonColor;
}) {
  const displayDate = useDisplayDate();
  const [query, setQuery] = useState(''), [chosen, setChosen] = useState<string | null>(null);
  const [mobileDay, setMobileDay] = useState(false), [mobilePreview, setMobilePreview] = useState(false);
  const entries = useMemo(() => {
    const list = nav.entries.filter((e) => e.id !== nav.currentId);
    if (hasWriting(document)) list.push({ id: nav.currentId, document });
    return list.filter((e) => e.document).sort((a, b) => (b.document?.date || '').localeCompare(a.document?.date || ''));
  }, [nav.entries, nav.currentId, document]);
  const dayEntries = entries.filter((e) => e.document?.date === nav.date);
  const memories = onThisDay(entries, nav.date);
  // This index exists only while the unlocked search page is mounted.
  const searchIndex = useMemo(() => nav.view === 'search'
    ? new Map(entries.map((e) => [e.id, memorySearchText(e.document!)])) : new Map<string, string>(), [entries, nav.view]);
  const list = nav.view === 'calendar' ? dayEntries : nav.view === 'memories' ? memories :
    nav.view === 'favourites' ? entries.filter((e) => e.document?.memory?.favourite) :
    nav.view === 'search' ? (query.trim() ? entries.filter((e) => matchesMemorySearch(searchIndex.get(e.id) || '', query)) : []) : entries;
  const selected = list.find((e) => e.id === chosen) || list[0];
  const bookmarks = entries.flatMap((e) => (e.document?.memory?.bookmarks || []).map((b) => ({ entry: e, bookmark: b })));
  function choose(id: string) { setChosen(id); setMobilePreview(true); }
  const details = nav.view === 'details';
  const left = details ? <Details doc={document} actions={actions} page={spread} visible={visible} defaultRibbon={defaultRibbon} /> :
    nav.view === 'calendar' ? <CalendarLeaf nav={nav} entries={entries} showDay={() => setMobileDay(true)} /> :
    <>
      <h2>{nav.view === 'index' ? 'Handwritten index' : viewLabels[nav.view]}</h2>
      {nav.view === 'search' && <label className="memory-search"><Search size={18} />
        <input aria-label="Search private memories" placeholder="Search this diary" value={query} onChange={(e) => { setQuery(e.target.value); setChosen(null); }} /></label>}
      {nav.view === 'bookmarks' ? (bookmarks.length ? bookmarks.map(({ entry, bookmark }) =>
        <button className="index-line" key={entry.id + bookmark.id} type="button" onClick={() => nav.onOpen(entry.id, bookmark.id)}>
          <span className={'ribbon-swatch ribbon--' + bookmark.color} />{bookmark.name}<small>Page {bookmark.anchor.page + 1} · {displayDate(entry.document!.date)}</small>
        </button>) : <p>No bookmarks yet.</p>) :
        list.length ? list.map((e) => <button className={'index-line' + (selected?.id === e.id ? ' index-line--selected' : '')}
          type="button" key={e.id} aria-label={[e.document?.title || 'Untitled entry', displayDate(e.document!.date), 'Page 1',
            e.document?.memory?.mood && memoryLabel(e.document.memory.mood), e.document?.memory?.favourite && 'Favourite',
            !!e.document?.memory?.bookmarks?.length && 'Has bookmarks'].filter(Boolean).join(', ')}
          onClick={() => nav.view === 'index' ? nav.onOpen(e.id) : choose(e.id)}>
          {e.document?.memory?.mood && <MemoryIllustration mood={e.document.memory.mood} />}
          <span>{e.document?.title || 'Untitled entry'}<small>{displayDate(e.document!.date)} · Page 1</small></span>
          {e.document?.memory?.favourite && <Star size={16} fill="#bb8732" />}
          {!!e.document?.memory?.bookmarks?.length && <i className={'ribbon-swatch ribbon--' + e.document.memory.bookmarks[0].color} />}
        </button>) : <p>{nav.view === 'search' && !query.trim() ? 'Search text, titles, captions, dates or memory details.' : 'No entries to show.'}</p>}
    </>;
  const right = details ? <>
    <h2>Current entry</h2><p className="memory-date">{displayDate(document.date)}</p><h3>{document.title || 'Untitled entry'}</h3>
    {document.memory?.mood && <MemoryIllustration mood={document.memory.mood} className="detail-stamp" />}
    {document.memory?.weather && <MemoryIllustration weather={document.memory.weather} className="detail-stamp" />}
    <p>Return to writing to choose another page for a ribbon.</p>
    <button type="button" onClick={() => nav.onView('writing')}>Return to writing</button>
  </> : nav.view === 'calendar' ? <>
    <h2>{displayDate(nav.date)}</h2>
    {dayEntries.length > 1 && <div className="day-entry-list">{dayEntries.map((e) =>
      <button type="button" key={e.id} aria-pressed={selected?.id === e.id} onClick={() => setChosen(e.id)}>{e.document?.title || 'Untitled entry'}</button>)}</div>}
    {selected ? <Preview entry={selected} nav={nav} /> : <p>No entry for this date yet.</p>}
    <button type="button" onClick={() => nav.onNew(nav.date)}>Write for this date</button>
  </> : nav.view === 'memories' ? <>
    <h2>On this day</h2><p className="memory-date">{displayDate(nav.date)}</p>
    {selected ? <Preview entry={selected} nav={nav} /> : <p>No earlier memories for this date.</p>}
  </> : nav.view === 'bookmarks' ? <>
    <h2>Ribbon index</h2><p>Choose a ribbon to return to its page.</p>
  </> : selected ? <><h2>Entry</h2><Preview entry={selected} nav={nav} /></> : <><h2>Entry</h2><p>Choose an entry to preview it here.</p></>;
  return <div className="memory-pages">
    {visible === 1 && ((nav.view === 'calendar' && mobileDay) || (nav.view !== 'calendar' && mobilePreview)) &&
      <section className="memory-leaf memory-leaf--single"><button className="ink-link" type="button" onClick={() => {
        setMobileDay(false); setMobilePreview(false);
      }}>← Back to {nav.view === 'calendar' ? 'calendar' : viewLabels[nav.view]}</button>{right}</section>}
    {(visible !== 1 || (nav.view === 'calendar' ? !mobileDay : !mobilePreview)) && <>
      <section className={'memory-leaf ' + (visible === 1 ? 'memory-leaf--single' : 'memory-leaf--left')}>{left}</section>
      {visible === 2 && <section className="memory-leaf memory-leaf--right">{right}</section>}
    </>}
    {visible === 1 && nav.view === 'calendar' && !mobileDay &&
      <button className="memory-mobile-day" type="button" onClick={() => setMobileDay(true)}>View selected day →</button>}
  </div>;
}
