import {useInkControl, useInkTarget} from '../reader/sharedInk';
import {useWritingProtection} from '../reader/writingProtection';
import {useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';

type Stroke = {opacity?: number; points: {x: number; y: number}[]; color: string; width: number};
export default function NoteImageViewer({src, onSave, onClose}: {src: string; onSave: (file: File) => Promise<void>; onClose: () => void}) {
  const [zoom, setZoom] = useState(1);
  const [tool] = useInkControl('annotationTool'), [color] = useInkControl('annotationColor'), [width] = useInkControl('annotationWidth'), [eraserSize] = useInkControl('eraserSize'), [penOnly] = useInkControl('penOnly'), [palmProtection] = useInkControl('palmProtection');
  useWritingProtection(Boolean(tool) && palmProtection);
  const colors = {black:'#111111',red:'#e60012',blue:'#2468d8',pink:'#db477a',green:'#2c9b61',yellow:'#e3b821'};
  const history = useRef<Stroke[][]>([]);
  const [undoDepth,setUndoDepth] = useState(0);
  const undo = () => {const previous=history.current.pop(); if(previous) setStrokes(previous); setUndoDepth(history.current.length);};
  const activateInk = useInkTarget('image:' + src, {undo, depth: undoDepth});
  const [size, setSize] = useState({width: 0, height: 0}), [strokes, setStrokes] = useState<Stroke[]>([]);
  const [draft, setDraft] = useState<Stroke>(), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const panCleanup = useRef<() => void>(() => {});
  useEffect(() => () => panCleanup.current(), []);
  const image = useRef<HTMLImageElement>(null), sheet = useRef<HTMLDivElement>(null);
  const gesture = useRef<{id: number; stroke: Stroke; before: Stroke[]; erasing: boolean} | null>(null);
  const scale = Math.min(1, 800 / Math.max(1, size.width));
  const point = (event: {clientX: number; clientY: number}) => {
    const bounds = sheet.current!.getBoundingClientRect();
    return {x: Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)), y: Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height))};
  };
  const erase = (position: {x:number;y:number}) => {
    const bounds=sheet.current!.getBoundingClientRect();
    const distance=(start:{x:number;y:number},end:{x:number;y:number})=>{
      const deltaX=(end.x-start.x)*bounds.width,deltaY=(end.y-start.y)*bounds.height;
      const offsetX=(position.x-start.x)*bounds.width,offsetY=(position.y-start.y)*bounds.height;
      const ratio=Math.max(0,Math.min(1,(offsetX*deltaX+offsetY*deltaY)/(deltaX*deltaX+deltaY*deltaY || 1)));
      return Math.hypot(offsetX-ratio*deltaX,offsetY-ratio*deltaY);
    };
    setStrokes(items=>items.filter(stroke=>!stroke.points.some((value,index)=>distance(stroke.points[Math.max(0,index-1)],value)<=eraserSize/2+stroke.width*bounds.width/2)));
  };
  const save = async () => {
    if (busy || !image.current || !strokes.length) return;
    setBusy(true); setError('');
    try {
      const canvas = document.createElement('canvas');
      const ratio = Math.min(1, Math.sqrt(16000000 / (size.width * size.height)));
      canvas.width = Math.max(1, Math.round(size.width * ratio)); canvas.height = Math.max(1, Math.round(size.height * ratio));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('无法生成标注图片。');
      context.drawImage(image.current, 0, 0, canvas.width, canvas.height);
      context.lineCap = 'round'; context.lineJoin = 'round';
      for (const stroke of strokes) {
        context.globalAlpha = stroke.opacity ?? 1; context.beginPath(); context.strokeStyle = stroke.color; context.lineWidth = stroke.width * canvas.width;
        stroke.points.forEach((value, index) => {if (!index) context.moveTo(value.x * canvas.width, value.y * canvas.height); else context.lineTo(value.x * canvas.width, value.y * canvas.height);});
        context.stroke();
      }
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('无法导出标注图片。')), 'image/png'));
      if (blob.size > 20 * 1024 * 1024) throw new Error('标注图片超过20MB，请减少图片尺寸后重试。');
      await onSave(new File([blob], '便签图片-标注.png', {type: 'image/png'})); onClose();
    } catch (reason) {setError(reason instanceof Error ? reason.message : '保存失败，标注仍保留在窗口中。');}
    finally {setBusy(false);}
  };
  return createPortal(<div onPointerDownCapture={activateInk} onFocusCapture={activateInk} className="note-image-modal" role="dialog" aria-modal="true" aria-label="便签图片缩放与标注" onKeyDown={event => {
    event.stopPropagation();
    if(event.ctrlKey && !event.shiftKey && event.key.toLowerCase() === 'z' && !(event.target as HTMLElement).closest('input,textarea')){event.preventDefault();undo();}
    if (event.key === 'Escape' && !busy) onClose();
  }}>
    <header><strong>便签图片</strong><button type="button" disabled={busy} onClick={onClose}>关闭</button></header>
    <div className="note-image-tools">
      <button type="button" onClick={() => setZoom(value => Math.max(.25, value - .25))}>缩小</button>
      <input aria-label="图片缩放" type="range" min="25" max="400" step="5" value={zoom * 100} onChange={event => setZoom(Number(event.target.value) / 100)}/>
      <output>{Math.round(zoom * 100)}%</output><button type="button" onClick={() => setZoom(value => Math.min(4, value + .25))}>放大</button><button type="button" onClick={() => setZoom(1)}>恢复大小</button>
      <button type="button" disabled={!strokes.length || busy} onClick={() => void save()}>{busy ? '保存中…' : '另存标注副本'}</button>
    </div>
    <p>标注使用上方通用手写工具；点击「完成」后可拖动查看，选择「仅手写笔」时手指也可拖动。副本与原图一起保存，关闭会丢弃未保存标注。</p>
    {error && <p role="alert">{error}</p>}
    <div className="note-image-scroll" onWheel={event => {if (event.ctrlKey) {event.preventDefault(); setZoom(value => Math.max(.25, Math.min(4, value + (event.deltaY < 0 ? .1 : -.1))));}}}>
      <div className="note-image-sheet" ref={sheet} style={size.width ? {width: size.width * scale * zoom, height: size.height * scale * zoom} : {}}
        onPointerDown={event => {
          if (busy || !size.width || event.button !== 0) return;
          if (!tool || (event.pointerType === 'touch' && penOnly)) {
            panCleanup.current();
            event.currentTarget.setPointerCapture(event.pointerId);
            const scroll = event.currentTarget.parentElement!, startX = event.clientX, startY = event.clientY, left = scroll.scrollLeft, top = scroll.scrollTop;
            const move = (next: PointerEvent) => {if (next.pointerId === event.pointerId) {scroll.scrollLeft = left + startX - next.clientX; scroll.scrollTop = top + startY - next.clientY;}};
            const finish = () => {panCleanup.current = () => {}; window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', finish); window.removeEventListener('pointercancel', finish);};
            panCleanup.current = finish;
            window.addEventListener('pointermove', move); window.addEventListener('pointerup', finish); window.addEventListener('pointercancel', finish); return;
          }
          if (gesture.current) return;
          event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId);
          const stroke = {points: [point(event)], color:colors[color], width, opacity: tool === 'marker' ? .35 : 1};
          history.current.push(strokes); setUndoDepth(history.current.length);
          gesture.current = {id: event.pointerId, stroke, before: strokes, erasing: tool === 'eraser'};
          if(tool === 'eraser') erase(point(event)); else setDraft(stroke);
        }}
        onPointerMove={event => {const active = gesture.current; if (active?.id !== event.pointerId) return; if(active.erasing){erase(point(event));return;} active.stroke = {...active.stroke, points: [...active.stroke.points, point(event)]}; setDraft(active.stroke);}}
        onPointerUp={event => {const active = gesture.current; if (active?.id !== event.pointerId) return; gesture.current = null; if(active.erasing) return; const points = [...active.stroke.points, point(event)]; setStrokes(value => [...value, {...active.stroke, points}]); setDraft(undefined);}}
        onPointerCancel={() => {if(gesture.current){setStrokes(gesture.current.before);history.current.pop();setUndoDepth(history.current.length);} gesture.current = null; setDraft(undefined);}}
        onLostPointerCapture={() => {gesture.current = null; setDraft(undefined);}}>
        <img ref={image} src={src} alt="便签图片原图" draggable={false} onLoad={event => setSize({width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight})} onError={() => setError('图片读取失败，请关闭后重新打开。')}/>
        {size.width > 0 && <svg viewBox={`0 0 ${size.width} ${size.height}`} aria-hidden="true">{[...strokes, ...(draft ? [draft] : [])].map((stroke, index) => <polyline key={index} points={stroke.points.map(value => `${value.x * size.width},${value.y * size.height}`).join(' ')} fill="none" stroke={stroke.color} opacity={stroke.opacity ?? 1} strokeWidth={stroke.width * size.width} strokeLinecap="round" strokeLinejoin="round"/>)}</svg>}
      </div>
    </div>
  </div>, document.body);
}
