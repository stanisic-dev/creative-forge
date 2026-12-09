export type Command =
  | 'undo'
  | 'redo'
  | 'export'
  | 'help'
  | 'theme'
  | 'next-page'
  | 'prev-page'
  | 'batch'
  | 'close';

export interface KeyLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  /** True when focus is in a text input: plain-letter shortcuts must not fire. */
  typing: boolean;
}

export const SHORTCUTS: ReadonlyArray<{ keys: string; command: Command; label: string }> = [
  { keys: 'Ctrl Z', command: 'undo', label: 'Undo' },
  { keys: 'Ctrl Shift Z', command: 'redo', label: 'Redo' },
  { keys: 'Ctrl E', command: 'export', label: 'Export current creative' },
  { keys: 'B', command: 'batch', label: 'Open batch from CSV' },
  { keys: 'T', command: 'theme', label: 'Toggle dark / light' },
  { keys: '] / [', command: 'next-page', label: 'Next / previous page' },
  { keys: '?', command: 'help', label: 'Show shortcuts' },
  { keys: 'Esc', command: 'close', label: 'Close dialog' },
];

export function commandFor(e: KeyLike): Command | undefined {
  const mod = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();
  if (mod && !e.altKey) {
    if (k === 'z') return e.shiftKey ? 'redo' : 'undo';
    if (k === 'y') return 'redo';
    if (k === 'e') return 'export';
    return undefined;
  }
  if (e.key === 'Escape') return 'close';
  if (e.typing || e.altKey) return undefined;
  if (e.key === '?') return 'help';
  if (k === 't') return 'theme';
  if (k === 'b') return 'batch';
  if (e.key === ']') return 'next-page';
  if (e.key === '[') return 'prev-page';
  return undefined;
}
