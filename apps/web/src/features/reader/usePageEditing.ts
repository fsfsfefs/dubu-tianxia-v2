import {useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject} from 'react';
import './PageEditing.css';
import {useDocumentScope} from '../../shared/useDocumentScope';

type Options = {
  documentId: string; count: number; root: RefObject<HTMLDivElement | null>;
  beforeSave: (pages: (number | null)[]) => Promise<void>;
  saved: (pages: (number | null)[], selected: number) => void;
  failed: (message: string) => void;
};
type Gesture = {id: number; page: number; x: number; y: number; active: boolean; timer: number; host: HTMLElement};

export function usePageEditing(options: Options) {
  const capture=useDocumentScope(options.documentId);
  const current = useRef(options); current.current = options;
  const [order, setOrder] = useState<number[] | null>(null);
  const orderRef = useRef<number[] | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false), suppressClick = useRef(false);
  const frame = useRef<number | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const revision = useRef<{revision: string; page_count: number} | null>(null);
  useEffect(()=>{revision.current=null;},[options.documentId]);
  const clear = () => {
    const previous = gesture.current;
    gesture.current = null;
    if (frame.current !== null) window.cancelAnimationFrame(frame.current);
    frame.current = null;
    if (previous) {
      window.clearTimeout(previous.timer);
      if (previous.host.hasPointerCapture(previous.id)) previous.host.releasePointerCapture(previous.id);
    }
    setDragging(null);
  };
  useEffect(() => {
    const root = options.root.current;
    const preventScroll = (event: TouchEvent) => {if (gesture.current?.active) event.preventDefault();};
    root?.addEventListener('touchmove', preventScroll, {passive:false});
    return () => {root?.removeEventListener('touchmove', preventScroll);};
  });
  useEffect(() => () => clear(), [options.documentId, options.count]);

  const updateDrag = () => {
    const state=gesture.current,root=current.current.root.current;
    if (!state?.active || !root) return;
    const bounds=root.getBoundingClientRect();
    if(state.y<bounds.top+40)root.scrollTop-=12;
    if(state.y>bounds.bottom-40)root.scrollTop+=12;
    const target=window.document.elementFromPoint(state.x,state.y)?.closest<HTMLElement>('[data-page-sort]');
    if (target) {
      const pages=orderRef.current!;
      const from=pages.indexOf(state.page),to=pages.indexOf(Number(target.dataset.pageSort));
      const box=target.getBoundingClientRect(),middle=box.top+box.height/2;
      if (to>=0 && to!==from && (to>from ? state.y>=middle : state.y<=middle)) {
        const next=[...pages]; next.splice(to,0,next.splice(from,1)[0]);
        orderRef.current=next;setOrder(next);
      }
    }
    frame.current=window.requestAnimationFrame(updateDrag);
  };

  const save = async (pages: (number | null)[], selected: number) => {
    if (saving.current) return;
    saving.current = true; setBusy(true);
    const state = current.current;
    const valid=capture();
    try {
      if (!revision.current) {
        const response = await fetch(`/api/documents/${state.documentId}/pages`);
        const metadata = await response.json();
        if (!response.ok) throw Error(metadata.detail || '读取页面失败');
        revision.current=metadata;
      }
      const metadata = revision.current!;
      if (!valid()) return;
      if (metadata.page_count !== state.count) throw Error('教材已更新，请重新打开后再操作。');
      await state.beforeSave(pages);
      if (!valid()) return;
      const result = await fetch(`/api/documents/${state.documentId}/pages`, {method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({expected_revision:metadata.revision,pages})});
      const data = await result.json();
      if (!result.ok) throw Error(data.detail || '保存页面失败');
      if (!valid()) return;
      revision.current=data;
      state.saved(pages,selected);
    } catch (reason) {revision.current=null;if(valid())state.failed(reason instanceof Error ? reason.message : '保存页面失败');}
    finally {saving.current=false; setBusy(false); setOrder(null); orderRef.current=null;}
  };
  const insert = (page: number) => {
    if (saving.current || gesture.current) return;
    const pages: (number | null)[] = Array.from({length:options.count}, (_,index)=>index+1);
    pages.splice(page,0,null);
    void save(pages,page);
  };
  const remove = (page: number) => {
    if (saving.current || gesture.current || options.count<=1) return;
    const pages=Array.from({length:options.count},(_,index)=>index+1).filter(number=>number!==page);
    void save(pages,Math.min(page,pages.length));
  };
  const down = (event: ReactPointerEvent<HTMLDivElement>, page: number) => {
    if (saving.current || gesture.current || event.button !== 0 || (event.target as HTMLElement).closest('.thumbnail-star')) return;
    suppressClick.current=false;
    const host=current.current.root.current;
    if (!host) return;
    const state: Gesture = {id:event.pointerId,page,x:event.clientX,y:event.clientY,active:false,timer:0,host};
    state.timer = window.setTimeout(()=>{
      if (gesture.current !== state) return;
      state.active=true; suppressClick.current=true;
      state.host.setPointerCapture(state.id);
      orderRef.current=Array.from({length:current.current.count},(_,index)=>index+1);
      setOrder(orderRef.current); setDragging(page);
      frame.current=window.requestAnimationFrame(updateDrag);
    },450);
    gesture.current=state;
  };
  const move = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state=gesture.current;
    if (!state || state.id!==event.pointerId) return;
    if (!state.active) {
      if (Math.hypot(event.clientX-state.x,event.clientY-state.y)>8) clear();
      return;
    }
    event.preventDefault();
    state.x=event.clientX;state.y=event.clientY;
  };
  const end = (event: ReactPointerEvent<HTMLDivElement>, cancelled=false) => {
    const state=gesture.current;
    if (!state || state.id!==event.pointerId) return;
    const pages=orderRef.current;
    clear();
    if (!cancelled && state.active && pages?.some((page,index)=>page!==index+1)) void save(pages,pages.indexOf(state.page)+1);
    else {setOrder(null);orderRef.current=null;}
  };
  return {order,dragging,busy,insert,remove,down,move,end,
    suppressClick: (event: React.MouseEvent) => {if(suppressClick.current || saving.current){event.preventDefault();event.stopPropagation();}},
  };
}
