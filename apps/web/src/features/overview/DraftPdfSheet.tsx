import {useEffect, useRef, useState, type CSSProperties, type PointerEvent} from 'react';
import type {PDFDocumentProxy} from 'pdfjs-dist';
import type {useDraftInk} from './useDraftInk';
import {AnnotationLayer} from '../reader/AnnotationLayer';
import type {DraftLink, DraftRect} from './chapterDrafts';

export const defaultDraftRect: DraftRect = {x: .05, y: .05, width: .28, height: .06};
export const draftLinkLabel = (link: {label: string; page: number}) => link.label || `教材 PDF 第 ${link.page} 页`;
type Point = {x: number; y: number};

function locate(event: PointerEvent<HTMLDivElement>): Point {
  const bounds = event.currentTarget.getBoundingClientRect();
  return {x: Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)),
    y: Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height))};
}

function dragRect(start: Point, end: Point, size: DraftRect): DraftRect {
  const width = Math.abs(start.x - end.x), height = Math.abs(start.y - end.y);
  if (width < .012 && height < .012) {
    return {x: Math.min(start.x, 1 - size.width), y: Math.min(start.y, 1 - size.height), width: size.width, height: size.height};
  }
  const w = Math.max(.01, width), h = Math.max(.01, height);
  return {x: Math.min(start.x, end.x, 1 - w), y: Math.min(start.y, end.y, 1 - h), width: w, height: h};
}

function rectStyle(rect: DraftRect): CSSProperties {
  return {left: rect.x * 100 + '%', top: rect.y * 100 + '%', width: rect.width * 100 + '%', height: rect.height * 100 + '%'};
}

export function DraftPdfSheet({pdf, number, aspect, renderWidth, visible, links, editing, rect, ink, onAspect, onPlace, onJump, onEditLink, onResizeLink}: {
  pdf: PDFDocumentProxy; number: number; aspect: number; renderWidth: number; visible: boolean;
  links: DraftLink[]; editing: boolean; rect?: DraftRect; ink: ReturnType<typeof useDraftInk>;
  onAspect: (number: number, aspect: number) => void; onPlace: (rect: DraftRect) => void;
  onJump: (page: number, label: string) => void;
  onResizeLink?: (link: DraftLink, rect: DraftRect) => Promise<unknown>;
  onEditLink: (rect: DraftRect, link?: DraftLink) => void;
}) {
  const resizing = useRef<{id: number; link: DraftLink; startX: number; startY: number; width: number; height: number; rect: DraftRect} | null>(null);
  const [resizePreview, setResizePreview] = useState<{id: string; rect: DraftRect}>();
  const resizeRect = (event: PointerEvent<HTMLElement>) => {
    const drag = resizing.current;
    if (!drag || drag.id !== event.pointerId) return;
    drag.rect = {...drag.rect,
      width: Math.max(.01, Math.min(1 - drag.rect.x, drag.link.rect!.width + (event.clientX - drag.startX) / drag.width)),
      height: Math.max(.01, Math.min(1 - drag.rect.y, drag.link.rect!.height + (event.clientY - drag.startY) / drag.height))};
    setResizePreview({id: drag.link.id, rect: drag.rect});
  };
  const hold = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const touch = useRef<{id: number; x: number; y: number} | undefined>(undefined);
  const [menu, setMenu] = useState<{point: Point; link?: DraftLink}>();
  const clearHold = () => {clearTimeout(hold.current); hold.current = undefined; touch.current = undefined;};
  useEffect(() => () => clearTimeout(hold.current), []);
  useEffect(() => {
    const cancel = () => clearHold();
    const down = (event: globalThis.PointerEvent) => {if (touch.current && event.pointerId !== touch.current.id) clearHold();};
    const move = (event: globalThis.PointerEvent) => {
      const active = touch.current;
      if (active?.id === event.pointerId && Math.hypot(event.clientX - active.x, event.clientY - active.y) > 10) clearHold();
    };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', cancel, true);
    window.addEventListener('pointercancel', cancel, true);
    window.addEventListener('blur', cancel);
    return () => {
      clearHold();
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', cancel, true);
      window.removeEventListener('pointercancel', cancel, true);
      window.removeEventListener('blur', cancel);
    };
  }, []);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stroke = useRef<{id: number; start: Point} | null>(null);
  const [preview, setPreview] = useState<DraftRect>();
  const [error, setError] = useState('');
  useEffect(() => {
    if (!visible) return;
    let live = true;
    let render: ReturnType<Awaited<ReturnType<typeof pdf.getPage>>['render']> | undefined;
    void pdf.getPage(number).then(page => {
      if (!live || !canvas.current) return;
      const base = page.getViewport({scale: 1});
      onAspect(number, base.width / base.height);
      const pixels = renderWidth * (window.devicePixelRatio || 1);
      const viewport = page.getViewport({scale: Math.min(pixels / base.width || 1, 3200 / Math.max(base.width, base.height))});
      canvas.current.width = Math.ceil(viewport.width);
      canvas.current.height = Math.ceil(viewport.height);
      render = page.render({canvas: canvas.current, viewport});
      return render.promise;
    }).catch(reason => {if (live) setError(reason instanceof Error ? reason.message : '无法预览此页。');});
    return () => {live = false; render?.cancel();};
  }, [pdf, number, visible, onAspect, renderWidth]);

  const drawing = editing && visible;
  const box = preview ?? rect;
  return <div className={`chapter-draft-sheet${drawing ? ' placing' : ''}`} data-page-number={number} style={{aspectRatio: aspect}}
    onContextMenu={event => {if (menu || touch.current) event.preventDefault();}}
    onPointerDownCapture={event => {
      if ((event.target as HTMLElement).closest('.chapter-draft-touch-menu, [data-draft-resize]')) return;
      if (event.pointerType !== 'touch') return;
      if (touch.current) {clearHold(); return;}
      setMenu(undefined);
      if (editing) return;
      const host = event.currentTarget;
      const point = locate(event);
      const target = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-link-id]');
      const link = links.find(item => item.id === target?.dataset.linkId);
      touch.current = {id: event.pointerId, x: event.clientX, y: event.clientY};
      hold.current = setTimeout(() => {
        setMenu({point, link});
        // Cancel any pending touch ink/pan before showing the menu.
        host.dispatchEvent(new CustomEvent('reader-touch-gesture', {bubbles: true}));
        clearHold();
      }, 650);
    }}
    onPointerMoveCapture={event => {
      const active = touch.current;
      if (active?.id === event.pointerId && Math.hypot(event.clientX - active.x, event.clientY - active.y) > 10) clearHold();
    }}
    onPointerUpCapture={clearHold} onPointerCancelCapture={clearHold}
    onClickCapture={event => {if (menu && !(event.target as HTMLElement).closest('.chapter-draft-touch-menu, [data-draft-resize]')) {event.preventDefault(); event.stopPropagation();}}}
    onPointerDown={event => {
      if (!drawing || event.button !== 0 || stroke.current) return;
      stroke.current = {id: event.pointerId, start: locate(event)};
      event.currentTarget.setPointerCapture(event.pointerId);
    }}
    onPointerMove={event => {
      const active = stroke.current;
      if (active?.id === event.pointerId) setPreview(dragRect(active.start, locate(event), rect ?? defaultDraftRect));
    }}
    onPointerUp={event => {
      const active = stroke.current;
      if (active?.id !== event.pointerId) return;
      stroke.current = null;
      setPreview(undefined);
      onPlace(dragRect(active.start, locate(event), rect ?? defaultDraftRect));
    }}
    onLostPointerCapture={event => {
      if (stroke.current?.id !== event.pointerId) return;
      stroke.current = null;
      setPreview(undefined);
    }}>
    {visible && (error ? <p role="alert">{error}</p> : <canvas ref={canvas} aria-label={`导入稿第 ${number} 页`}/>)}
    {visible && links.map(link => link.rect && <div key={link.id} className="chapter-draft-link-box"
      style={rectStyle(resizePreview?.id === link.id ? resizePreview.rect : link.rect)}>
      <button type="button" data-link-id={link.id} className="chapter-draft-overlay"
        title={`${draftLinkLabel(link)} · 教材 PDF ${link.page}`} disabled={drawing}
        onClick={() => onJump(link.page, draftLinkLabel(link))}>{draftLinkLabel(link)}</button>
      {onResizeLink && !editing && <button type="button" data-draft-resize aria-label={`调整跳转按钮大小：${draftLinkLabel(link)}`}
        className="chapter-draft-link-resize" title="拖动调整按钮大小，松开保存"
        onPointerDown={event => {
          if (event.button !== 0 || resizing.current) return;
          event.preventDefault(); event.stopPropagation(); clearHold();
          const sheet = event.currentTarget.closest('.chapter-draft-sheet')!.getBoundingClientRect();
          resizing.current = {id: event.pointerId, link, startX: event.clientX, startY: event.clientY, width: Math.max(1, sheet.width), height: Math.max(1, sheet.height), rect: {...link.rect!}};
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={event => {event.stopPropagation(); resizeRect(event);}}
        onPointerUp={event => {
          if (resizing.current?.id !== event.pointerId) return;
          event.preventDefault(); event.stopPropagation(); resizeRect(event);
          const drag = resizing.current!; resizing.current = null;
          void onResizeLink(drag.link, drag.rect).finally(() => setResizePreview(undefined));
        }}
        onPointerCancel={() => {resizing.current = null; setResizePreview(undefined);}}
        onLostPointerCapture={() => {if (resizing.current) {resizing.current = null; setResizePreview(undefined);}}}
        onClick={event => {event.preventDefault(); event.stopPropagation();}}>↘</button>}
    </div>)}
    {visible && <AnnotationLayer documentId={ink.id} page={number}
      dimensions={{width: 1000, height: 1000 / aspect}} zoom={renderWidth / 1000}
      highlights={ink.highlights.filter(item => item.page_number === number)}
      tool={ink.loaded && !editing ? ink.tools.annotationTool : null}
      color={ink.tools.annotationColor} width={ink.tools.annotationWidth}
      eraserSize={ink.tools.eraserSize} penOnly={ink.tools.penOnly}
      draft={ink.annotations.annotationDraft} onDraft={ink.annotations.setAnnotationDraft}
      onSave={(page, points, style) => {void ink.annotations.saveInkAnnotation(page, points, style);}}
      onErase={(page, points, dimensions, radius) => ink.annotations.eraseInkAt(page, points, dimensions, radius)}/>}
    {menu && <div className="chapter-draft-touch-menu" role="dialog" aria-label="跳转按钮选项"
      style={{left: `${Math.min(menu.point.x * 100, 55)}%`, top: `${Math.min(menu.point.y * 100, 85)}%`}}
      onPointerDown={event => event.stopPropagation()}>
      <button type="button" onClick={() => {onEditLink(menu.link?.rect ?? dragRect(menu.point, menu.point, defaultDraftRect), menu.link); setMenu(undefined);}}>
        {menu.link ? '编辑跳转按钮 / 调整大小' : '添加跳转按钮'}</button>
      <button type="button" onClick={() => setMenu(undefined)}>取消</button>
    </div>}
    {visible && box && <span className="chapter-draft-outline" style={rectStyle(box)} aria-hidden="true"/>}
  </div>;
}
