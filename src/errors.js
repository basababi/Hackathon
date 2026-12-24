// Remembers the last few errors on this phone, for the letter in report.js. Nothing is sent from here.
const key = 'hursurh-errors';
const kept = 3;

export const pageName = () => location.pathname + location.hash;
export const savedErrors = () => { try { return JSON.parse(localStorage.getItem(key)) ?? []; } catch { return []; } };

export function rememberError(error, now = new Date()) {
  const text = [error?.message ?? error, error?.stack].filter(part => typeof part === 'string').join(' ').replace(/\s+/g, ' ').slice(0, 220);
  // Browsers report this one about ordinary layout changes.
  if (!text || /ResizeObserver loop/.test(text)) return;
  try { localStorage.setItem(key, JSON.stringify([{ at: now.toISOString().slice(0, 16), page: pageName(), text }, ...savedErrors()].slice(0, kept))); }
  catch { /* A full phone. There is nothing to add to a letter then. */ }
}

export function watchErrors() {
  addEventListener('error', event => rememberError(event.error ?? event.message));
  addEventListener('unhandledrejection', event => rememberError(event.reason));
}
