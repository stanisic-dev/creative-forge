import { icon, type IconName } from '../icons.ts';

export const $ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document): T => {
  const el = root.querySelector<T>(sel);
  if (!el) throw new Error(`missing element ${sel}`);
  return el;
};

export function esc(s: string): string {
  return s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string,
  );
}

/* ---------- toasts ---------- */

type Tone = 'ok' | 'warn' | 'info';
const TONE_ICON: Record<Tone, IconName> = { ok: 'check', warn: 'alert', info: 'info' };

export function toast(message: string, tone: Tone = 'ok', ms = 3200): void {
  let host = document.querySelector<HTMLElement>('.toasts');
  if (!host) {
    host = document.createElement('div');
    host.className = 'toasts';
    host.setAttribute('role', 'status');
    host.setAttribute('aria-live', 'polite');
    document.body.append(host);
  }
  const el = document.createElement('div');
  el.className = `toast toast-${tone}`;
  el.innerHTML = `${icon(TONE_ICON[tone])}<span>${esc(message)}</span>`;
  host.append(el);
  setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 250);
  }, ms);
}

/* ---------- modal ---------- */

export interface ModalHandle {
  root: HTMLElement;
  body: HTMLElement;
  close: () => void;
}

let openModal: ModalHandle | undefined;

export function isModalOpen(): boolean {
  return openModal !== undefined;
}

export function closeModal(): void {
  openModal?.close();
}

/**
 * Accessible dialog: focus moves in and is trapped, Esc and the backdrop close it,
 * focus returns to the opener. No native `alert`/`confirm`/`prompt` anywhere.
 */
export function modal(opts: {
  title: string;
  iconName: IconName;
  html: string;
  wide?: boolean;
  onClose?: () => void;
}): ModalHandle {
  openModal?.close();
  const opener = document.activeElement as HTMLElement | null;
  const root = document.createElement('div');
  root.className = 'modal-backdrop';
  root.innerHTML = `
    <div class="modal${opts.wide ? ' modal-wide' : ''}" role="dialog" aria-modal="true" aria-labelledby="modal-title">
      <header class="modal-head">
        <span class="chip-ico">${icon(opts.iconName)}</span>
        <h2 id="modal-title">${esc(opts.title)}</h2>
        <button class="icon-btn" data-close aria-label="Close">${icon('close')}</button>
      </header>
      <div class="modal-body">${opts.html}</div>
    </div>`;
  document.body.append(root);
  const body = $('.modal-body', root);
  const focusables = () =>
    [
      ...root.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), textarea, a[href], [tabindex]:not([tabindex="-1"])',
      ),
    ].filter((el) => el.offsetParent !== null);
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      handle.close();
    } else if (e.key === 'Tab') {
      const f = focusables();
      if (f.length === 0) return;
      const first = f[0] as HTMLElement;
      const last = f[f.length - 1] as HTMLElement;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };
  const handle: ModalHandle = {
    root,
    body,
    close: () => {
      if (openModal !== handle) return;
      openModal = undefined;
      root.removeEventListener('keydown', onKey);
      root.remove();
      opts.onClose?.();
      opener?.focus?.();
    },
  };
  root.addEventListener('keydown', onKey);
  root.addEventListener('mousedown', (e) => {
    if (e.target === root) handle.close();
  });
  root.querySelector('[data-close]')?.addEventListener('click', () => handle.close());
  openModal = handle;
  requestAnimationFrame(() => (focusables()[1] ?? focusables()[0])?.focus());
  return handle;
}

/* ---------- files ---------- */

export function download(bytes: Uint8Array | Blob, name: string, mime = 'application/octet-stream'): void {
  const blob = bytes instanceof Blob ? bytes : new Blob([bytes as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function pickFile(accept: string): Promise<File | undefined> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.addEventListener('change', () => resolve(input.files?.[0]));
    input.addEventListener('cancel', () => resolve(undefined));
    input.click();
  });
}

export function readDataUrl(file: Blob): Promise<string> {
  return new Promise((ok, fail) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => fail(r.error ?? new Error('read failed'));
    r.readAsDataURL(file);
  });
}
