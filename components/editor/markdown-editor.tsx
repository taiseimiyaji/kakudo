import { reviewHighlightField, setReviewHighlight } from "./highlight-extension";
import type { FindingSelection, HighlightRange } from "../../modules/editor/review-highlight";
import { codePasteWithLineBreak, pasteAction, type InterceptedPaste } from "../../modules/editor/paste-policy";
import { memo, useEffect, useImperativeHandle, useRef, type Ref } from "react";
import { quoteEdit } from "../../modules/editor/quote-edit";
import { Compartment, EditorState, StateEffect, StateField, Text } from "@codemirror/state";
import { EditorView, keymap, drawSelection } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, invertedEffects, isolateHistory, undo } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { HighlightStyle, defaultHighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { installKeyboardReturn, type KeyboardReturn } from "./keyboard-return";
import { noteSearch, openNoteSearch } from "./note-search";
import { readingViewportY, type ReadingPosition } from "../../modules/editor/read-position";

const calmMarkdownHighlightStyle = HighlightStyle.define(
  defaultHighlightStyle.specs.map((spec, index) => {
    // 0: meta/punctuation (#, **, >), 1: link, 2: heading, 7: url/atom, 8: literal/code, 17: comment/quote
    if (index === 0) return { tag: spec.tag, color: "#9b968d" };
    if (index === 1) return { tag: spec.tag, color: "#2c6496", textDecoration: "underline", textDecorationColor: "rgba(44, 100, 150, 0.32)" };
    if (index === 2) return { tag: spec.tag, fontWeight: "700", color: "#1c1f23" };
    if (index === 7) return { tag: spec.tag, color: "#4b6b88" };
    if (index === 8) return { tag: spec.tag, color: "#334155", fontFamily: "var(--font-mono)", fontSize: "0.9em" };
    if (index === 17) return { tag: spec.tag, color: "#6b665e" };
    return spec;
  }),
);

export type MarkdownEditorHandle = { openSearch: () => void; applyQuote: (paste: InterceptedPaste, after: string) => void; restoreContent: (content: string) => void; undoRestore: () => boolean; rememberPosition: () => void; captureReadingAnchor: (header: HTMLElement | null) => ReadingPosition | null; restoreFocus: () => void; restoreFocusAt: (position: ReadingPosition) => void };
export const MarkdownEditor = memo(function MarkdownEditor({ initialContent, focusOnMount = false, onChange, onPaste, onCompositionChange, highlight = null, highlightRequest = null, editorRef }: { initialContent: string; focusOnMount?: boolean; onChange: (content: string, historyEvent: "undo" | "redo" | null) => void; onPaste: (paste: InterceptedPaste) => void; onCompositionChange?: (composing: boolean) => void; highlight?: HighlightRange | null; highlightRequest?: FindingSelection | null; editorRef?: Ref<MarkdownEditorHandle> }) {
  const viewRef = useRef<EditorView | null>(null);
  const keyboardReturn = useRef<KeyboardReturn | null>(null);
  const lastHighlightRequest = useRef<FindingSelection | null>(null);
  const lastHighlight = useRef<HighlightRange | null>(null);
  const position = useRef<{ pageY: number; editorY: number } | null>(null);
  const host = useRef<HTMLDivElement>(null);
  const callback = useRef(onChange);
  const pasteCallback = useRef(onPaste);
  const compositionCallback = useRef(onCompositionChange);
  const setLineBreak = useRef(StateEffect.define<string>()).current;
  const lineBreakCompartment = useRef(new Compartment()).current;
  const lineBreakField = useRef(StateField.define<string>({
    create: () => initialContent.includes("\r\n") ? "\r\n" : "\n",
    update: (value, transaction) => transaction.effects.find((effect) => effect.is(setLineBreak))?.value ?? value,
  })).current;
  useEffect(() => { compositionCallback.current = onCompositionChange; }, [onCompositionChange]);
  useImperativeHandle(editorRef, () => ({ openSearch() {
    if (viewRef.current) openNoteSearch(viewRef.current);
  }, rememberPosition() {
    const view = viewRef.current;
    if (view) position.current = { pageY: window.scrollY, editorY: view.scrollDOM.scrollTop };
  }, captureReadingAnchor(header) {
    const view = viewRef.current;
    if (!view || window.scrollY <= 32) return null;
    const rect = view.contentDOM.getBoundingClientRect(), viewportY = readingViewportY(header);
    if (rect.bottom <= (header?.getBoundingClientRect().bottom ?? 0) || rect.top >= window.innerHeight || rect.width <= 0) return null;
    const y = Math.max(rect.top + 1, Math.min(viewportY, rect.bottom - 1));
    const sourcePosition = view.posAtCoords({ x: Math.min(rect.right - 1, rect.left + 32), y });
    return sourcePosition === null ? null : { offset: view.state.sliceDoc(0, sourcePosition).length, viewportY };
  }, restoreFocus() {
    const view = viewRef.current;
    if (!view) return;
    keyboardReturn.current?.cancel();
    const remembered = position.current;
    position.current = null;
    if (remembered) {
      view.contentDOM.focus({ preventScroll: true });
      view.scrollDOM.scrollTop = remembered.editorY;
      window.scrollTo({ top: remembered.pageY, behavior: "instant" });
    } else view.focus();
  }, restoreFocusAt({ offset, viewportY }) {
    const view = viewRef.current;
    if (!view) return;
    if (position.current) {
      // Returning to a draft keeps the exact caret, selection and writing scroll.
      const remembered = position.current;
      position.current = null;
      keyboardReturn.current?.cancel();
      view.contentDOM.focus({ preventScroll: true });
      view.scrollDOM.scrollTop = remembered.editorY;
      window.scrollTo({ top: remembered.pageY, behavior: "instant" });
      return;
    }
    keyboardReturn.current?.cancel();
    // HAST positions count CRLF pairs; CodeMirror positions count one break.
    const sourceOffset = Math.max(0, Math.min(offset, initialContent.length));
    const anchor = Math.min(view.state.doc.length, initialContent.slice(0, sourceOffset).replace(/\r\n/g, "\n").length);
    view.dispatch({ selection: { anchor }, effects: EditorView.scrollIntoView(anchor, { y: "center" }) });
    view.focus();
    requestAnimationFrame(() => {
      if (viewRef.current !== view) return;
      const rect = view.coordsAtPos(anchor);
      if (rect) window.scrollBy({ top: rect.top - viewportY, behavior: "instant" });
    });
  }, applyQuote(paste, after) {
    const view = viewRef.current;
    if (!view || view.state.sliceDoc() !== paste.content) throw new Error("編集中の本文が変わりました。最新の保存内容を確認してください。");
    keyboardReturn.current?.cancel();
    view.dispatch({ ...quoteEdit(paste, after), annotations: isolateHistory.of("full"), userEvent: "input.paste" });
    view.focus();
  }, restoreContent(content) {
    const view = viewRef.current;
    if (!view) throw new Error("ノートを閉じています");
    keyboardReturn.current?.cancel();
    const separator = content.includes("\r\n") ? "\r\n" : "\n";
    const transaction = view.state.update({ changes: { from: 0, to: view.state.doc.length, insert: Text.of(content.split(separator)) },
      effects: setLineBreak.of(separator), annotations: isolateHistory.of("full"), userEvent: "input.local-recovery" });
    if (transaction.state.sliceDoc() !== content) throw new Error("端末下書きの本文を編集器へ正確に復元できませんでした。");
    view.dispatch(transaction);
  }, undoRestore() {
    const view = viewRef.current;
    return !!view && undo(view);
  } }), []);
  useEffect(() => { pasteCallback.current = onPaste; }, [onPaste]);
  useEffect(() => { callback.current = onChange; }, [onChange]);
  useEffect(() => {
    const view = new EditorView({ parent: host.current!, state: EditorState.create({ doc: initialContent, extensions: [
      reviewHighlightField, history(), drawSelection(), noteSearch(), keymap.of([...defaultKeymap, ...historyKeymap]), markdown(), syntaxHighlighting(calmMarkdownHighlightStyle),
      lineBreakField, lineBreakCompartment.of(EditorState.lineSeparator.of(initialContent.includes("\r\n") ? "\r\n" : "\n")),
      EditorState.transactionExtender.of((transaction) => {
        const separator = transaction.effects.find((effect) => effect.is(setLineBreak))?.value;
        return separator ? { effects: lineBreakCompartment.reconfigure(EditorState.lineSeparator.of(separator)) } : null;
      }),
      invertedEffects.of((transaction) => transaction.effects.filter((effect) => effect.is(setLineBreak)).map(() => setLineBreak.of(transaction.startState.field(lineBreakField)))), EditorView.lineWrapping,
      EditorView.contentAttributes.of({ "aria-label": "Markdown本文", role: "textbox", "aria-multiline": "true" }),
      EditorView.domEventHandlers({ compositionstart() { compositionCallback.current?.(true); }, compositionend() { compositionCallback.current?.(false); }, paste(event, view) {
        const text = event.clipboardData?.getData("text/plain") ?? "";
        const kind = pasteAction(view.state, text);
        if (kind === "allow") {
          const insert = codePasteWithLineBreak(text, view.state.lineBreak);
          if (insert === text) return false;
          event.preventDefault();
          view.dispatch({ ...view.state.replaceSelection(insert), scrollIntoView: true, userEvent: "input.paste" });
          return true;
        }
        event.preventDefault();
        if (text) pasteCallback.current({ kind, text, content: view.state.sliceDoc(), from: view.state.sliceDoc(0, view.state.selection.main.from).length, to: view.state.sliceDoc(0, view.state.selection.main.to).length });
        return true;
      }, drop(event) { event.preventDefault(); return true; } }),
      EditorView.updateListener.of((update) => { if (update.docChanged) callback.current(update.state.sliceDoc(), update.transactions.some((transaction) => transaction.isUserEvent("redo")) ? "redo" : update.transactions.some((transaction) => transaction.isUserEvent("undo")) ? "undo" : null); }),
    ] }) });
    viewRef.current = view;
    // A control chosen while the note loaded keeps the user's focus.
    if (focusOnMount && document.activeElement === document.body) view.focus();
    const returning = installKeyboardReturn(view);
    keyboardReturn.current = returning;
    return () => { returning.destroy(); keyboardReturn.current = null; viewRef.current = null; view.destroy(); };
    // A document session owns its initial content; parent keys remount it on reload.
  }, [initialContent, focusOnMount]);
  useEffect(() => {
    const view = viewRef.current; if (!view) return;
    // Revalidating a decoration after Undo must preserve Undo's restored caret.
    const navigate = !!highlight && !!highlightRequest && highlightRequest !== lastHighlightRequest.current;
    const sameRange = (lastHighlight.current?.from ?? -1) === (highlight?.from ?? -1) && (lastHighlight.current?.to ?? -1) === (highlight?.to ?? -1);
    lastHighlightRequest.current = highlightRequest;
    lastHighlight.current = highlight;
    if (!navigate && sameRange) return;
    keyboardReturn.current?.cancel();
    view.dispatch({
      effects: highlight ? [setReviewHighlight.of(highlight), EditorView.scrollIntoView(highlight.from, { y: "center" })] : setReviewHighlight.of(null),
      ...(navigate ? { selection: { anchor: highlight.from } } : {}),
    });
    if (highlight) view.focus();
  }, [highlight, highlightRequest, initialContent]);
  return <div className="markdown-editor" ref={host} />;
});
