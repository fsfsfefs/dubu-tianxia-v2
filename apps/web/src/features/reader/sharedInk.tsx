import {useEffect, useSyncExternalStore} from 'react';
import type {Dispatch, SetStateAction} from 'react';
import type {AnnotationTool} from '../../PdfPages';
import type {Highlight} from '../../api';
import {readAnnotationInput, saveAnnotationInput} from './annotationInput';
import {readPalmProtection, PALM_SETTING} from './writingProtection';

const defaults = readAnnotationInput();
let controls = {annotationTool: null as AnnotationTool, annotationColor: 'blue' as Highlight['color'], annotationWidth: .004, eraserSize: defaults.eraserSize, penOnly: defaults.penOnly, palmProtection: readPalmProtection(), annotationToolbarOpen: false};
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {listeners.add(listener); return () => {listeners.delete(listener);};};
function update<Key extends keyof typeof controls>(key: Key, value: SetStateAction<typeof controls[Key]>) {
  controls = {...controls, [key]: typeof value === 'function' ? (value as (previous: typeof controls[Key]) => typeof controls[Key])(controls[key]) : value};
  saveAnnotationInput(controls.eraserSize, controls.penOnly);
  try {localStorage.setItem(PALM_SETTING, String(controls.palmProtection));} catch {}
  listeners.forEach(listener => listener());
}
export function useInkControl<Key extends keyof typeof controls>(key: Key): [typeof controls[Key], Dispatch<SetStateAction<typeof controls[Key]>>] {
  const state = useSyncExternalStore(subscribe, () => controls);
  return [state[key], value => update(key, value)];
}
type Target = {undo: () => unknown; depth: number; marks?: () => void};
const targets = new Map<string, Target>();
let selected = '';
let current: Target | undefined;
const targetListeners = new Set<() => void>();
const emitTarget = () => {current = targets.get(selected); targetListeners.forEach(listener => listener());};
export function useInkTarget(id: string, target: Target, enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    targets.set(id, target); if (!targets.has(selected)) selected = id; emitTarget();
  }, [id, enabled, target.undo, target.depth, target.marks]);
  useEffect(() => () => {targets.delete(id); if (selected === id) selected = targets.keys().next().value || ''; emitTarget();}, [id, enabled]);
  return () => {if (enabled && targets.has(id)) {selected = id; emitTarget();}};
}
export function undoActiveInk() {return current?.undo();}
export function SharedInkToolbar() {
  const state = useSyncExternalStore(subscribe, () => controls);
  const target = useSyncExternalStore(listener => {targetListeners.add(listener); return () => {targetListeners.delete(listener);};}, () => current);
  useEffect(() => {
    const undo = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !state.annotationTool || (event.target as HTMLElement)?.closest('input,textarea,[contenteditable="true"]')) return;
      if (event.ctrlKey && !event.shiftKey && event.key.toLowerCase() === 'z') {event.preventDefault(); undoActiveInk();}
    };
    window.addEventListener('keydown', undo);return () => window.removeEventListener('keydown', undo);
  }, [state.annotationTool]);
  if (!target) return null;
  if (!state.annotationToolbarOpen) return <button className="shared-ink-launcher" type="button" onClick={() => {update('annotationToolbarOpen', true); if (!state.annotationTool) update('annotationTool', 'pen');}}>手写工具</button>;
  return <div className="annotation-toolbar annotation-input-tools shared-ink-toolbar" aria-label="通用标注工具">
    {(target.marks || [...targets.values()].find(value => value.marks)?.marks) && <button onClick={() => (target.marks || [...targets.values()].find(value => value.marks)?.marks)?.()}>标记列表</button>}
    {(['pen','marker','eraser'] as const).map((tool,index) => <button key={tool} className={state.annotationTool === tool ? 'active' : ''} onClick={() => update('annotationTool', tool)}>{['画笔','荧光笔','橡皮擦'][index]}</button>)}
    <span className="annotation-colors">{(['black','red','blue','pink','green','yellow'] as Highlight['color'][]).map(color => <button key={color} className={`color ${color} ${state.annotationColor === color ? 'selected' : ''}`} aria-label={`选择${color}标注色`} onClick={() => update('annotationColor', color)}/>)}</span>
    <label>粗细<input type="range" min="1" max="16" step="0.5" value={state.annotationWidth * 1000} onChange={event => update('annotationWidth', Number(event.target.value) / 1000)}/></label>
    <label>橡皮大小<input aria-label="橡皮大小" type="range" min="8" max="80" step="2" value={state.eraserSize} onChange={event => update('eraserSize', Number(event.target.value))}/><output>{state.eraserSize}px</output></label>
    <label><input type="checkbox" checked={state.palmProtection} onChange={event => update('palmProtection', event.target.checked)}/>加强防误触</label>
    <label className="pen-only"><input type="checkbox" checked={state.penOnly} onChange={event => update('penOnly', event.target.checked)}/>仅手写笔</label>
    <button disabled={!target.depth} onClick={() => void undoActiveInk()}>撤销 Ctrl+Z</button>
    <button onClick={() => update('annotationToolbarOpen', false)}>收起手写面板</button>
    <button onClick={() => {update('annotationTool', null); update('annotationToolbarOpen', false);}}>完成</button>
  </div>;
}
