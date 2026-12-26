import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { tags } from '@lezer/highlight';

/** CodeMirror on the app's own colours: transparent, no gutter rule, works in light and dark. */
const chrome = EditorView.theme({
  '&': { backgroundColor: 'transparent', color: 'var(--foreground)', height: '100%', fontSize: '13px' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.7' },
  '.cm-content': { caretColor: 'var(--foreground)', padding: '0' },
  '.cm-gutter.cm-lineNumbers .cm-gutterElement': { paddingLeft: '0' },
  '.cm-gutters': { backgroundColor: 'transparent', color: 'color-mix(in oklch, var(--muted-foreground) 70%, transparent)', border: 'none' },
  '.cm-activeLine': { backgroundColor: 'color-mix(in oklch, var(--foreground) 4%, transparent)' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--foreground)' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--foreground)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground':
    { backgroundColor: 'color-mix(in oklch, var(--foreground) 14%, transparent)' },
  '.cm-foldGutter .cm-gutterElement': { color: 'var(--muted-foreground)' },
  '.cm-matchingBracket': { backgroundColor: 'color-mix(in oklch, var(--foreground) 10%, transparent)', outline: 'none' },
  // Suggestions and hints look like the app's menus.
  '.cm-tooltip': { backgroundColor: 'var(--popover)', color: 'var(--popover-foreground)', border: '1px solid var(--border)', borderRadius: '10px', boxShadow: '0 8px 24px rgb(0 0 0 / 0.18)', overflow: 'hidden' },
  '.cm-tooltip.cm-tooltip-autocomplete > ul': { fontFamily: 'var(--font-mono)', fontSize: '13px', maxHeight: '15em', padding: '4px' },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li': { padding: '3px 8px', borderRadius: '6px', lineHeight: '1.5' },
  '.cm-tooltip-autocomplete ul li[aria-selected]': { backgroundColor: 'color-mix(in oklch, var(--foreground) 10%, transparent)', color: 'var(--foreground)' },
  '.cm-completionIcon': { display: 'none' },
  '.cm-completionMatchedText': { textDecoration: 'none', fontWeight: '700' },
  '.cm-completionDetail': { color: 'var(--muted-foreground)', fontStyle: 'normal' },
  // The find bar.
  '.cm-panels': { backgroundColor: 'var(--popover)', color: 'var(--popover-foreground)' },
  '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--border)' },
  '.cm-panels.cm-panels-bottom': { borderTop: '1px solid var(--border)' },
  '.cm-textfield': { backgroundColor: 'color-mix(in oklch, var(--foreground) 6%, transparent)', color: 'inherit', border: '1px solid var(--border)', borderRadius: '6px' },
  '.cm-button': { backgroundImage: 'none', backgroundColor: 'color-mix(in oklch, var(--foreground) 8%, transparent)', color: 'inherit', border: 'none', borderRadius: '6px' },
  '.cm-panel.cm-search [name=close]': { color: 'inherit' },
  '.cm-foldPlaceholder': { backgroundColor: 'color-mix(in oklch, var(--foreground) 8%, transparent)', color: 'var(--muted-foreground)', border: 'none' },
});

/** Mid-tone colours that read on both light and dark backgrounds. */
const highlight = HighlightStyle.define([
  { tag: [tags.tagName, tags.angleBracket], color: '#8b7cf6' },
  { tag: tags.attributeName, color: '#38a3d6' },
  { tag: [tags.string, tags.attributeValue], color: '#22a06b' },
  { tag: tags.comment, color: 'var(--muted-foreground)', fontStyle: 'italic' },
  { tag: [tags.typeName, tags.standard(tags.name)], color: '#8b7cf6' },
  { tag: tags.function(tags.variableName), color: '#38a3d6' },
  { tag: [tags.keyword, tags.processingInstruction, tags.documentMeta, tags.controlKeyword, tags.modifier], color: '#d4883a' },
  { tag: [tags.number, tags.bool, tags.atom], color: '#d4883a' },
  { tag: [tags.propertyName, tags.definition(tags.variableName)], color: '#38a3d6' },
]);

export const codeTheme = [chrome, syntaxHighlighting(highlight)];
