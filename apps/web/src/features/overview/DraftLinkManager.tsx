import {useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import type {DraftLink} from './chapterDrafts';
import {draftLinkLabel} from './DraftPdfSheet';

type Props = {links: DraftLink[]; busy: boolean; error: string; onClose: () => void; onLocate: (link: DraftLink) => void; onJump: (link: DraftLink) => void; onEdit: (link: DraftLink) => void; onDelete: (link: DraftLink) => void};
export function DraftLinkManager({links, busy, error, onClose, onLocate, onJump, onEdit, onDelete}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState('');
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  const filtered = links.filter(link => `${draftLinkLabel(link)} ${link.anchor} ${link.page}`.toLowerCase().includes(query.trim().toLowerCase()));
  return createPortal(<dialog ref={dialog} className="draft-link-manager" aria-label="管理全部跳转"
    onCancel={event => {event.preventDefault(); if (!busy) onClose();}}
    onClick={event => {if (event.target === event.currentTarget && !busy) {
      const bounds = event.currentTarget.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) onClose();
    }}}>
    <header><strong>全部跳转（{links.length}）</strong><button type="button" disabled={busy} aria-label="关闭跳转管理" onClick={onClose}>关闭</button></header>
    <label className="draft-link-search">搜索<input autoFocus type="search" aria-label="搜索跳转名称或页码" placeholder="名称、总结页码或教材页码" value={query} onChange={event => setQuery(event.target.value)}/></label>
    <p className="draft-link-hint">定位或编辑后自动收起，正文阅读位置不因打开列表改变。</p>
    {error && <p role="alert">{error}</p>}
    <ul className="draft-link-results">
      {filtered.map(link => <li key={link.id}>
        <div className="draft-link-description"><strong title={draftLinkLabel(link)}>{draftLinkLabel(link)}</strong><small>总结第 {link.anchor} 页 → 教材第 {link.page} 页</small></div>
        <div className="draft-link-actions">
          <button type="button" disabled={busy} onClick={() => onLocate(link)}>定位</button>
          <button type="button" disabled={busy} onClick={() => onJump(link)}>跳转</button>
          <button type="button" disabled={busy} onClick={() => onEdit(link)}>编辑</button>
          <button type="button" disabled={busy} onClick={() => onDelete(link)}>删除</button>
        </div>
      </li>)}
      {!filtered.length && <li className="draft-link-empty">{links.length ? '没有匹配的跳转。' : '尚未添加跳转。'}</li>}
    </ul>
    <footer>{query.trim() ? `找到 ${filtered.length} / ${links.length} 项` : `共 ${links.length} 项`} · 列表可独立滚动 · Esc 关闭</footer>
  </dialog>, document.body);
}
