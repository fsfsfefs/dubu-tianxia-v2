import {useRef, useState} from 'react';
import type {PDFDocumentProxy} from 'pdfjs-dist';
import {PdfThumbnail} from '../../PdfPages';
import './PageOrganizer.css';

type Props = {documentId: string; pdf: PDFDocumentProxy; current: number; onClose: () => void; beforeSave: () => Promise<void>; onFailure: () => void};
type Sheet = {id: string; page: number | null};

export function PageOrganizer({documentId, pdf, current, onClose, beforeSave, onFailure}: Props) {
  const [sheets, setSheets] = useState<Sheet[]>(() => Array.from({length: pdf.numPages}, (_, i) => ({id: String(i+1), page: i+1})));
  const [revision, setRevision] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const drag = useRef<string | null>(null);
  const [selected, setSelected] = useState(String(current));
  const move = (id: string, target: string) => setSheets(items => {
    if (id === target) return items;
    const next = [...items], from = next.findIndex(item => item.id === id), to = next.findIndex(item => item.id === target);
    if (from < 0 || to < 0) return items;
    next.splice(to, 0, next.splice(from, 1)[0]);
    return next;
  });
  const start = async () => {
    setBusy(true);
    try {
      const response = await fetch(`/api/documents/${documentId}/pages`);
      const data = await response.json();
      if (!response.ok) throw Error(data.detail || '页面读取失败');
      if (data.page_count !== pdf.numPages) throw Error('教材已更新，请重新打开。');
      setRevision(data.revision);
    } catch (reason) {setError(String(reason));}
    finally {setBusy(false);}
  };
  const save = async () => {
    setBusy(true); setError('');
    try {
      await beforeSave();
      const response = await fetch(`/api/documents/${documentId}/pages`, {method:'PUT', headers:{'Content-Type':'application/json'}, body:JSON.stringify({expected_revision:revision,pages:sheets.map(item=>item.page)})});
      const data = await response.json();
      if (!response.ok) throw Error(data.detail || '保存页面失败');
      window.location.reload();
    } catch (reason) {onFailure(); setError(String(reason)); setBusy(false);}
  };
  return <div className="page-organizer" role="dialog" aria-modal="true" aria-label="编辑页面顺序" onKeyDown={event=>{if(event.key==='Escape'&&!busy)onClose();}}>
    <header><strong>编辑页面</strong><button disabled={busy} onClick={onClose}>取消</button></header>
    <p>拖动页面旁的手柄排序。选择一页后可在后面插入空白页；保存前会自动备份，保存后重新载入教材。跨章节移动后请校对目录层级与总结范围，历史正文中的页码文字保留。</p>
    {!revision && <button disabled={busy} onClick={()=>void start()}>开始编辑</button>}
    {error && <p role="alert">{error}</p>}
    {revision && <><nav><button disabled={busy || sheets.length >= pdf.numPages+100} onClick={()=>{const id=crypto.randomUUID();setSheets(items=>{const next=[...items];next.splice(next.findIndex(item=>item.id===selected)+1,0,{id,page:null});return next;});setSelected(id);}}>在所选页后插入空白页</button><button disabled={busy} onClick={()=>void save()}>{busy?'正在备份并保存…':'保存页序'}</button></nav>
      <div className="page-organizer-list" ref={root}>{sheets.map((sheet,index)=><article key={sheet.id} data-sheet-id={sheet.id} data-selected={selected===sheet.id}>
        <div className="page-organizer-actions"><button disabled={busy} className="page-drag-handle" aria-label={`拖动第 ${index+1} 页`} onPointerDown={event=>{setSelected(sheet.id);drag.current=sheet.id;event.currentTarget.setPointerCapture(event.pointerId);}} onPointerMove={event=>{
          if(drag.current!==sheet.id || !event.currentTarget.hasPointerCapture(event.pointerId))return;
          const list=root.current!, bounds=list.getBoundingClientRect();
          if(event.clientY<bounds.top+40)list.scrollTop-=18;
          if(event.clientY>bounds.bottom-40)list.scrollTop+=18;
          const target=window.document.elementFromPoint(event.clientX,event.clientY)?.closest<HTMLElement>('[data-sheet-id]');
          if(target?.dataset.sheetId)move(sheet.id,target.dataset.sheetId);
        }} onPointerUp={()=>{drag.current=null;}} onPointerCancel={()=>{drag.current=null;}}>↕ 拖动</button>
        <button disabled={busy||index===0} onClick={()=>move(sheet.id,sheets[index-1].id)}>上移</button><button disabled={busy||index===sheets.length-1} onClick={()=>move(sheet.id,sheets[index+1].id)}>下移</button></div>
        <button disabled={busy} onClick={()=>setSelected(sheet.id)} aria-pressed={selected===sheet.id}>第 {index+1} 页 · {sheet.page===null?'空白页':`原第 ${sheet.page} 页`}</button>
        {sheet.page !== null ? <PdfThumbnail pdf={pdf} pageNumber={sheet.page} current={false} marked={false} scrollRoot={root} onSelect={()=>setSelected(sheet.id)} onToggleMark={()=>setSelected(sheet.id)}/> : <button disabled={busy} onClick={()=>setSheets(items=>items.filter(item=>item.id!==sheet.id))}>移除空白页</button>}
      </article>)}</div></>}
  </div>;
}
