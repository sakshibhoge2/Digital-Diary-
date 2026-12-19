import { BookOpen, MoreHorizontal } from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { covers, type CoverId } from '../../bookshelf/covers';
import { coverCssPosition, coverLines, embossColours } from '../../personalisation/coverDesign';
import type { Personalisation } from '../../personalisation/settings';
import { BOOK_IMAGE } from '../../bookshelf/shelfLayout';
import type { ShelfDiary } from '../../context/DiaryLibraryContext';

export function BookTitle({ title, cover, width, settings }: { title: string; cover: CoverId; width: number; settings?: Personalisation }) {
  if (settings) {
    const [light, shade] = embossColours[settings.cover.embossing];
    return <span className="custom-cover-lettering" aria-hidden="true" style={{
      top: coverCssPosition(settings) + '%', color: light, textShadow: '0 1px 1px ' + shade + ', 0 -1px 1px ' + shade,
    }}>
      {coverLines(title, settings).map((line, i) => <span key={i} style={{ fontSize: i ? Math.max(8, width * .033) : Math.max(11, width * .085) }}>{line}</span>)}
    </span>;
  }
  const length = Array.from(title).length;
  const size = Math.max(11, Math.min(width * .115, width * (length > 38 ? .055 : length > 20 ? .075 : length > 10 ? .095 : .115)));
  const script = /\p{Script=Latin}/u.test(title) && !/[^\p{Script=Latin}\p{M}\p{N}\p{P}\p{Z}]/u.test(title);
  return <span className={'cover-title' + (script ? ' cover-title--script' : '') +
    (cover === 'ivory' || cover === 'rose' ? ' cover-title--dark' : '')}
    style={{ fontSize: size } as CSSProperties}>{title}</span>;
}

export function DiaryBook({ diary, imageWidth, imageHeight, onOpen, onAction }: {
  diary: ShelfDiary; imageWidth: number; imageHeight: number; onOpen: (rect: DOMRect) => void;
  onAction: (action: 'rename' | 'cover' | 'personalise' | 'export', returnFocus: HTMLButtonElement | null) => void;
}) {
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const open = () => { if (imageRef.current) onOpen(imageRef.current.getBoundingClientRect()); };
  useEffect(() => {
    if (!menu) return;
    const close = (event: PointerEvent) => { if (!menuRef.current?.contains(event.target as Node)) setMenu(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setMenu(false); };
    window.addEventListener('pointerdown', close); window.addEventListener('keydown', escape);
    return () => { window.removeEventListener('pointerdown', close); window.removeEventListener('keydown', escape); };
  }, [menu]);
  const metadata = diary.metadata;
  if (!metadata) return <div className="unreadable-book" style={{ width: imageWidth * BOOK_IMAGE.width, height: imageHeight * .8 }}>
    <BookOpen size={28} /><span>Unreadable diary</span><small>Metadata could not be decrypted.</small>
  </div>;
  return <div className="shelf-book" style={{ width: imageWidth * BOOK_IMAGE.width, height: imageHeight }}>
    <div className="book-contact" aria-hidden="true" />
    <button type="button" className="book-face" onClick={open} aria-label={'Open diary ' + metadata.title}
      style={{ width: imageWidth, height: imageHeight, left: -imageWidth * BOOK_IMAGE.left }}>
      <img ref={imageRef} src={covers[metadata.cover]} alt="" draggable={false} />
      <BookTitle title={metadata.title} cover={metadata.cover} width={imageWidth} settings={metadata.personalisation} />
    </button>
    <div className="book-menu" ref={menuRef}>
      <button ref={triggerRef} className="book-menu-trigger" type="button" aria-label={'Actions for ' + metadata.title}
        aria-expanded={menu} onClick={() => setMenu(!menu)}><MoreHorizontal size={20} /></button>
      {menu && <div className="book-menu-items">
        <button type="button" onClick={() => { setMenu(false); open(); }}>Open diary</button>
        <button type="button" onClick={() => { setMenu(false); onAction('rename', triggerRef.current); }}>Rename diary</button>
        <button type="button" onClick={() => { setMenu(false); onAction('cover', triggerRef.current); }}>Change cover</button>
        <button type="button" onClick={() => { setMenu(false); onAction('personalise', triggerRef.current); }}>Personalise</button>
        <button type="button" onClick={() => { setMenu(false); onAction('export', triggerRef.current); }}>Export &amp; Backup</button>
      </div>}
    </div>
  </div>;
}
