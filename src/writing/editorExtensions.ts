import { Extension } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Color, FontFamily, FontSize, TextStyle } from '@tiptap/extension-text-style';
import TextAlign from '@tiptap/extension-text-align';
import Highlight from '@tiptap/extension-highlight';
import type { Editor, JSONContent } from '@tiptap/core';
import { newEntry, validEntry } from './entry';
import { clipboardHtml } from './clipboard';

export const writingExtensions = [
  StarterKit.configure({ blockquote: false, code: false, codeBlock: false, heading: false,
    horizontalRule: false, bulletList: false, orderedList: false, listItem: false, listKeymap: false, link: false }),
  TextStyle, Color, FontFamily, FontSize,
  TextAlign.configure({ types: ['paragraph'], alignments: ['left', 'center', 'right'] }),
  Highlight.configure({ multicolor: true }),
];
const mime = 'application/x-dear-diary-fragment';
function copySelection(editor: Editor, event: ClipboardEvent, cut: boolean) {
  const { from, to, empty } = editor.state.selection;
  if (empty || !event.clipboardData) return false;
  event.clipboardData.setData('text/plain', editor.state.doc.textBetween(from, to, '\n'));
  try {
    const slice = editor.state.selection.content();
    event.clipboardData.setData(mime, JSON.stringify(slice.content.toJSON()));
    event.clipboardData.setData('text/html', editor.view.serializeForClipboard(slice).dom.innerHTML);
  } catch { /* Plain text remains available. */ }
  event.preventDefault();
  if (cut) editor.commands.deleteSelection();
  return true;
}
export const SafeClipboard = Extension.create({
  name: 'safeDiaryClipboard',
  addProseMirrorPlugins() { return []; },
  addKeyboardShortcuts() { return {}; },
});
export function safeClipboard(editor: Editor) {
  return {
    handleDOMEvents: {
      copy: (_view: unknown, event: ClipboardEvent) => copySelection(editor, event, false),
      cut: (_view: unknown, event: ClipboardEvent) => copySelection(editor, event, true),
    },
    handlePaste: (_view: unknown, event: ClipboardEvent) => {
      if (!event.clipboardData) return false;
      event.preventDefault();
      const rich = event.clipboardData.getData(mime);
      if (rich) {
        try {
          const nodes: JSONContent[] = JSON.parse(rich);
          const blocks = nodes.every((n) => n.type === 'paragraph') ? nodes : [{ type: 'paragraph', content: nodes }];
          const content: JSONContent = { type: 'doc', content: blocks };
          if (validEntry({ ...newEntry(), content })) { editor.commands.insertContent(blocks); return true; }
        } catch { /* Fall back to plain text. */ }
      }
      const formatted = clipboardHtml(event.clipboardData.getData('text/html'));
      if (formatted) { editor.commands.insertContent(formatted); return true; }
      const text = event.clipboardData.getData('text/plain');
      if (text) editor.commands.insertContent(text.replace(/\r\n?/g, '\n').split('\n').map((line) => ({
        type: 'paragraph', ...(line ? { content: [{ type: 'text', text: line }] } : {}),
      })));
      return true;
    },
  };
}
