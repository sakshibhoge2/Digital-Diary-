import { diaryAssets } from '../assets/images/diaryAssets';
import { covers, type DiaryMetadata } from '../bookshelf/covers';
import { BookTitle } from '../components/bookshelf/DiaryBook';
import { DeskBackdrop } from './DeskBackdrop';
import { paperColour, paperSpacing, ribbonColours, type Personalisation } from './settings';
import { SignatureMark } from './Signature';

export function OwnershipPage({ title, settings }: { title: string; settings: Personalisation }) {
  const { ownership: o, cover: c, signature } = settings;
  return <div className="ownership-page">
    <div className="ownership-frame">
      <p className="ownership-caption">This diary belongs to</p>
      {o.owner && <h2>{c.owner || title}</h2>}
      {o.botanical && <img className="ownership-botanical" src={diaryAssets.rose} alt="" />}
      {o.signature && signature.strokes.length > 0 && <SignatureMark value={signature} className="ownership-signature" />}
      {o.quotation && o.quote && <blockquote>{o.quote}</blockquote>}
      {o.date && o.startDate && <p>Begun <time dateTime={o.startDate}>{o.startDate}</time></p>}
      {o.photo && o.image && <img className="ownership-photo" src={o.image} alt="Personal ownership photograph" />}
    </div>
  </div>;
}
export function paperVariables(p: Personalisation): React.CSSProperties {
  return {
    '--paper-tint': paperColour(p.paper.theme), '--paper-line': p.paper.lineColour,
    '--paper-opacity': p.paper.opacity + '%', '--paper-margin': p.paper.margin + '%',
    '--paper-spacing': paperSpacing(p.paper) + 'px',
  } as React.CSSProperties;
}
export function StudioPreview({ metadata }: { metadata: DiaryMetadata }) {
  const p = metadata.personalisation!;
  const h = p.handwriting;
  return <div className="personal-preview" style={paperVariables(p)}>
    <DeskBackdrop environment={p.environment} thumbnail />
    <div className="personal-preview-cover"><img src={covers[metadata.cover]} alt="" />
      <BookTitle title={metadata.title || 'My little world'} cover={metadata.cover} width={145} settings={p} />
      <span className="preview-ribbon" style={{ backgroundColor: ribbonColours[p.ribbon.colour], height: (7 + p.ribbon.length * .15) + 'px' }}>
        {p.ribbon.initials ? p.cover.initials : ''}{p.ribbon.charm && <i>◆</i>}
      </span>
    </div>
    <div className={'personal-preview-paper personal-paper--' + p.paper.layout.toLowerCase().replaceAll(' ', '-')}
      style={{ fontFamily: '"' + h.font + '", "Noto Serif Devanagari", serif', fontSize: Math.min(17, h.size * .7) + 'px',
        color: h.ink, letterSpacing: h.letterSpacing + 'px', lineHeight: h.lineHeight, textAlign: h.alignment }}>
      <p>Dear Diary,</p><p>Every day holds a story.</p><p lang="hi">प्रिय डायरी, आज का दिन</p>
      <p lang="mr">प्रिय रोजनिशी, आजचा दिवस</p>
    </div>
  </div>;
}
