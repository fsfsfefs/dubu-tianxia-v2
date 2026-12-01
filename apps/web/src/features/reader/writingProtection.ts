import {pointerControl} from './pointerControls';
import {useEffect} from 'react';
import {penInContact} from './annotationInput';

const owners = new Set<symbol>();
let release: (() => void) | undefined;
export const PALM_SETTING = 'reader-strong-palm-protection';
export function readPalmProtection() {
  try {return localStorage.getItem(PALM_SETTING) !== 'false';} catch {return true;}
}

// Window capture protects toolbars and outer scroll containers as well as the PDF.
export function installWritingProtection(win: Window, doc: Document, now = () => performance.now()) {
  const pens = new Set<number>();
  const touches = new Map<number, EventTarget>();
  const rejected = new Set<number>();
  const ended = new Map<number, number>();
  let lastTouch: {id: number; target: EventTarget | null; until: number} | undefined;
  let cooldown = -Infinity;
  let cancelling = false;
  const root = doc.documentElement;
  root.setAttribute('data-writing-protected', 'true');
  const stop = (event: Event) => {if (event.cancelable) event.preventDefault(); event.stopImmediatePropagation();};
  const edge = (event: PointerEvent) => {
    if (event.clientX >= win.innerWidth - 48) return true;
    let node = event.target as HTMLElement | null;
    while (node && node !== root) {
      if (node.nodeType === 1 && node.scrollHeight > node.clientHeight && /auto|scroll/.test(win.getComputedStyle(node).overflowY)) {
        const bounds = node.getBoundingClientRect();
        if (event.clientX >= bounds.right - 40 && event.clientX <= bounds.right && event.clientY >= bounds.top && event.clientY <= bounds.bottom) return true;
      }
      node = node.parentElement;
    }
    return false;
  };
  const rejectExistingTouches = () => {
    for (const [id, target] of touches) {
      if (rejected.has(id)) continue;
      rejected.add(id);
      // Cancel an already-started pan/ink gesture before latching the palm out.
      cancelling = true;
      try {target.dispatchEvent(new PointerEvent('pointercancel', {bubbles: true, pointerType: 'touch', pointerId: id}));}
      finally {cancelling = false;}
    }
  };
  const pointer = (raw: Event) => {
    if (cancelling) return;
    const event = raw as PointerEvent;
    for (const [id, until] of ended) if (now() > until) {ended.delete(id); rejected.delete(id);}
    const ending = event.type === 'pointerup' || event.type === 'pointercancel';
    if (event.pointerType === 'pen') {
      if (!ending && !pointerControl(event.target) && penInContact(event)) {
        pens.add(event.pointerId); cooldown = now() + 800; rejectExistingTouches();
      } else if (pens.delete(event.pointerId)) cooldown = now() + 800;
      return;
    }
    if (event.pointerType !== 'touch') return;
    if (event.type === 'pointerdown') {
      ended.delete(event.pointerId); rejected.delete(event.pointerId);
      if (event.target) touches.set(event.pointerId, event.target);
      lastTouch = {id: event.pointerId, target: pointerControl(event.target) || event.target, until: now() + 1200};
      if (pens.size || (!pointerControl(event.target) && (now() < cooldown || edge(event)))) rejected.add(event.pointerId);
    }
    if (rejected.has(event.pointerId)) {
      stop(event);
      if (ending) ended.set(event.pointerId, now() + 1200);
    }
    if (ending) {touches.delete(event.pointerId); if (lastTouch?.id === event.pointerId) lastTouch.until = now() + 1200;}
  };
  const click = (event: Event) => {
    const input = event as PointerEvent & {sourceCapabilities?: {firesTouchEvents?: boolean}};
    if (input.pointerType && input.pointerType !== 'touch') return;
    if (input.pointerType !== 'touch' && !input.sourceCapabilities?.firesTouchEvents) return;
    const sameTouch = lastTouch && now() < lastTouch.until && lastTouch.target === (pointerControl(event.target) || event.target);
    if (rejected.has(input.pointerId) || (sameTouch && rejected.has(lastTouch!.id))) stop(event);
  };
  const blur = () => {pens.clear(); touches.clear(); rejected.clear(); ended.clear(); lastTouch = undefined; cooldown = now() + 800;};
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) win.addEventListener(type, pointer, {capture: true, passive: false});
  win.addEventListener('click', click, true);
  win.addEventListener('contextmenu', click, true);
  win.addEventListener('blur', blur);
  return () => {
    root.removeAttribute('data-writing-protected');
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) win.removeEventListener(type, pointer, true);
    win.removeEventListener('click', click, true); win.removeEventListener('contextmenu', click, true); win.removeEventListener('blur', blur);
    pens.clear(); touches.clear(); rejected.clear(); ended.clear(); lastTouch = undefined;
  };
}
export function useWritingProtection(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const id = Symbol(); owners.add(id);
    if (!release) release = installWritingProtection(window, document);
    return () => {owners.delete(id); if (!owners.size) {release?.(); release = undefined;}};
  }, [enabled]);
}
