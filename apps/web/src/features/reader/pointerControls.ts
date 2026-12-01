export function pointerControl(target: EventTarget | null): Element | null {
  const element = target as Element | null;
  return element?.closest?.('button,a[href],input,select,textarea,label,summary,[role="button"],[role="slider"],[role="separator"],[contenteditable="true"],[data-draft-resize]') ?? null;
}
