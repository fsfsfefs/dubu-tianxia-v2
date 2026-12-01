import {useLayoutEffect, type RefObject} from 'react';

export function readMemory<T>(key: string, fallback: T): T {
  try {return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback;} catch {return fallback;}
}
export function writeMemory(key: string, value: unknown) {
  try {localStorage.setItem(key, JSON.stringify(value));} catch { /* Reading works without storage. */ }
}

// Save only actual scroll events, never zeroes caused by hiding/unmounting the panel.
// Retry while async previews are still acquiring their dimensions.
export function useSummaryScroll(key: string, root: RefObject<HTMLDivElement | null>, ready: boolean) {
  useLayoutEffect(() => {
    const host = root.current;
    if (!ready || !host) return;
    const saved = readMemory<{top: number; left: number}>(key, {top: 0, left: 0});
    const top = Number.isFinite(saved.top) ? Math.max(0, saved.top) : 0;
    const left = Number.isFinite(saved.left) ? Math.max(0, saved.left) : 0;
    let restoring = true;
    const restore = () => {
      if (!restoring || !host.clientHeight) return;
      host.scrollTop = top; host.scrollLeft = left;
      if (host.scrollHeight - host.clientHeight >= top && host.scrollWidth - host.clientWidth >= left) restoring = false;
    };
    const save = () => {
      if (!restoring && host.clientHeight && !host.closest('[hidden]')) writeMemory(key, {top: host.scrollTop, left: host.scrollLeft});
    };
    const interact = () => {restoring = false;};
    host.addEventListener('scroll', save);
    for (const event of ['pointerdown', 'wheel', 'keydown']) host.addEventListener(event, interact);
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(restore);
    observer?.observe(host);
    if (host.firstElementChild) observer?.observe(host.firstElementChild);
    restore();
    return () => {
      observer?.disconnect(); host.removeEventListener('scroll', save);
      for (const event of ['pointerdown', 'wheel', 'keydown']) host.removeEventListener(event, interact);
    };
  }, [key, root, ready]);
}
