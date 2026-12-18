import { useState } from 'react';
import { useEditorState, type Editor } from '@tiptap/react';
import { AlignCenter, AlignLeft, AlignRight, Bold, ChevronDown, Eraser, Highlighter, Italic,
  Redo2, Strikethrough, Underline, Undo2 } from 'lucide-react';
import { fonts, inks, sizes, type EntryDocument, type PaperStyle } from './entry';
import { validSignature, type Signature } from '../personalisation/settings';

export function WritingToolbar({ editor, document, onPreferences, signature }: {
  editor: Editor | null; document: EntryDocument; onPreferences: (patch: Partial<EntryDocument>) => void;
  signature?: Signature;
}) {
  const [more, setMore] = useState(false);
  const active = useEditorState({ editor, selector: ({ editor: e }) => ({
    bold: e?.isActive('bold'), italic: e?.isActive('italic'), underline: e?.isActive('underline'),
    strike: e?.isActive('strike'), highlight: e?.isActive('highlight'),
    align: e?.getAttributes('paragraph').textAlign || 'left',
    undo: e?.can().undo(), redo: e?.can().redo(),
  }) });
  function run(action: (e: Editor) => void) { if (editor) action(editor); }
  function preference(patch: Partial<EntryDocument['preferences']>) {
    onPreferences({ preferences: { ...document.preferences, ...patch } });
  }
  const button = (label: string, icon: React.ReactNode, action: () => void, pressed?: boolean, disabled = false) =>
    <button type="button" title={label} aria-label={label} aria-pressed={pressed} disabled={!editor || disabled}
      onMouseDown={(e) => e.preventDefault()} onClick={action}>{icon}</button>;
  const format = (name: string) => run((e) => { e.chain().focus().toggleMark(name).run(); });
  return <div className="writing-toolbar" role="toolbar" aria-label="Writing tools">
    <button className="tools-toggle" type="button" aria-expanded={more} onClick={() => setMore(!more)}>
      Writing tools <ChevronDown size={16} />
    </button>
    <div className={'tools-content' + (more ? ' tools-content--open' : '')}>
      <label className="tool-select"><span className="sr-only">Handwriting font</span>
        <select aria-label="Handwriting font" value={document.preferences.font} onChange={(event) => {
          const font = event.target.value as EntryDocument['preferences']['font'];
          preference({ font }); run((e) => { e.chain().focus().setFontFamily(font).run(); });
        }}>{fonts.map((f) => <option key={f}>{f}</option>)}</select>
      </label>
      <label className="tool-select"><span className="sr-only">Font size</span>
        <select aria-label="Font size" value={document.preferences.size} onChange={(event) => {
          const size = Number(event.target.value); preference({ size });
          run((e) => { e.chain().focus().setFontSize(size + 'px').run(); });
        }}>{sizes.map((s) => <option value={s} key={s}>{s} px</option>)}</select>
      </label>
      <label className="tool-select"><span className="sr-only">Ink colour</span>
        <select aria-label="Ink colour" value={inks.some((i) => i[1].toLowerCase() === document.preferences.ink.toLowerCase()) ? document.preferences.ink.toUpperCase() : 'custom'}
          onChange={(event) => {
            if (event.target.value === 'custom') return;
            const ink = event.target.value; preference({ ink });
            run((e) => { e.chain().focus().setColor(ink).run(); });
          }}>
          {inks.map(([name, value]) => <option key={name} value={value}>{name}</option>)}
          <option value="custom">Custom ink</option>
        </select>
      </label>
      <label className="custom-ink" title="Custom ink colour"><span className="sr-only">Custom ink colour</span>
        <input type="color" aria-label="Custom ink colour" value={document.preferences.ink} onChange={(event) => {
          const ink = event.target.value; preference({ ink }); run((e) => { e.chain().focus().setColor(ink).run(); });
        }} />
      </label>
      <span className="tool-divider" />
      {signature && validSignature(signature) && signature.strokes.length > 0 &&
        <button type="button" disabled={!editor} onMouseDown={(e) => e.preventDefault()}
          onClick={() => editor?.chain().focus().insertContent({ type: 'signature', attrs: { signature } }).run()}>Insert signature</button>}
      {button('Bold (Ctrl+B)', <Bold />, () => format('bold'), active?.bold)}
      {button('Italic (Ctrl+I)', <Italic />, () => format('italic'), active?.italic)}
      {button('Underline (Ctrl+U)', <Underline />, () => format('underline'), active?.underline)}
      {button('Undo (Ctrl+Z)', <Undo2 />, () => run((e) => { e.chain().focus().undo().run(); }), undefined, !active?.undo)}
      {button('Redo (Ctrl+Shift+Z)', <Redo2 />, () => run((e) => { e.chain().focus().redo().run(); }), undefined, !active?.redo)}
      <details className="extra-tools"><summary title="More formatting tools">More <ChevronDown size={15} /></summary>
        <div>
          {button('Strikethrough', <Strikethrough />, () => format('strike'), active?.strike)}
          {button('Highlight', <Highlighter />, () => run((e) => { e.chain().focus().toggleHighlight({ color: '#F1D78A' }).run(); }), active?.highlight)}
          {([['left', AlignLeft], ['center', AlignCenter], ['right', AlignRight]] as const).map(([align, Icon]) =>
            <span key={align}>{button('Align ' + align, <Icon />, () => run((e) => { e.chain().focus().setTextAlign(align).run(); }), active?.align === align)}</span>)}
          {button('Clear formatting', <Eraser />, () => run((e) => { e.chain().focus().unsetAllMarks().clearNodes().run(); }))}
        </div>
      </details>
      <label className="tool-select"><span className="sr-only">Paper style</span>
        <select aria-label="Paper style" value={document.paper} onChange={(event) => onPreferences({ paper: event.target.value as PaperStyle, paperOverride: true })}>
          <option value="ruled">Ruled</option><option value="blank">Blank</option><option value="dotted">Dotted</option>
        </select>
      </label>
    </div>
  </div>;
}
