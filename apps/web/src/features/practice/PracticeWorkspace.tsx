import {useEffect, useState} from 'react';
import type {useFlashcards} from './useFlashcards';
import {formatCardQuestion} from './formatCardQuestion';
type Props = {toolsCollapsed?: boolean; practice: ReturnType<typeof useFlashcards>; canGenerate: boolean; busy: boolean; error: string; onOpenCard: (id: string) => void};
export function PracticeWorkspace({toolsCollapsed = false, practice, canGenerate, busy, error, onOpenCard}: Props) {
  const {flashcards, recognizedCardCount, makeFlashcards, manualQuestion, setManualQuestion, manualAnswer, setManualAnswer,
    manualExplanation, setManualExplanation, addManualCard, editCard, removeFlashcard} = practice;
  const [query, setQuery] = useState('');
  const [compact, setCompact] = useState(() => {
    try {return window.localStorage.getItem('reader-practice-card-view') !== 'full';} catch {return true;}
  });
  useEffect(() => {try {window.localStorage.setItem('reader-practice-card-view', compact ? 'compact' : 'full');} catch {}}, [compact]);
  const documentId = flashcards[0]?.document_id;
  useEffect(() => {setQuery('');}, [documentId]);
  const categories = practice.categories ?? [];
  const filter = practice.categoryFilter ?? 'all';
  const selected = filter.startsWith('category:') ? filter.slice(9) : '';
  const positions = new Map(flashcards.map((card, index) => [card.id, index + 1]));
  const search = query.trim().toLocaleLowerCase().replace(/\s+/g, '');
  const pageSearch = /^(?:pdf|第)?(\d+)页?$/.exec(search);
  const numberSearch = /^第?(\d+)题$/.exec(search);
  const visibleCards = flashcards.filter(card => (filter === 'all' || (card.category || '') === selected)
    && (!search || (pageSearch ? card.page_number === Number(pageSearch[1]) : numberSearch ? positions.get(card.id) === Number(numberSearch[1])
      : card.question.toLocaleLowerCase().replace(/\s+/g, '').includes(search))));
  const brief = (question: string) => {
    const text = question.replace(/\s+/g, ' ').trim();
    return text.length > 100 ? text.slice(0, 100) + '…' : text;
  };
  const count = (name: string) => flashcards.filter(card => (card.category || '') === name).length;
  return <div className="cards-workspace">
        {!toolsCollapsed && <div className="card-generator question-recognizer">
          <div><strong>框选自动识题</strong><p>在 PDF 中启用“框选”，圈住题目区域后会自动识别其中全部问题并生成答案，不限制题目个数。</p></div>
          {recognizedCardCount > 0 && <span>本次识别 {recognizedCardCount} 题</span>}
          <button disabled={!canGenerate || busy} onClick={makeFlashcards}>{practice.recognizing ? `正在识题 ${practice.generationElapsed} 秒…` : busy ? '处理中…' : '重新识别当前框选'}</button>
        </div>}
        {practice.recognizing && <div role="status">正在等待模型返回题目、答案和解释，最多5分钟。<button type="button" onClick={practice.cancelGeneration}>取消等待</button></div>}
        {!toolsCollapsed && <details className="manual-card compact-manual"><summary>手动补充卡片</summary><div><textarea value={manualQuestion} maxLength={12000} onChange={event => setManualQuestion(event.target.value)} placeholder="手工卡片问题"/><textarea value={manualAnswer} maxLength={4000} onChange={event => setManualAnswer(event.target.value)} placeholder="答案"/><textarea value={manualExplanation} maxLength={12000} onChange={event => setManualExplanation(event.target.value)} placeholder="解释（选填）"/><button disabled={!manualQuestion.trim() || !manualAnswer.trim()} onClick={() => void addManualCard()}>添加卡片</button></div></details>}
        <section className="practice-categories" aria-label="题目分类">
          <label>题目分类<select aria-label="筛选题目分类" value={filter} onChange={event => practice.setCategoryFilter(event.target.value)} disabled={practice.categoryBusy}>
            <option value="all">全部题目（{flashcards.length}）</option>
            <option value="category:">未分类（{count('')}）</option>
            {categories.map(category => <option key={category.name} value={'category:' + category.name}>{category.name}（{count(category.name)}）</option>)}
          </select></label>
          <details><summary>管理分类</summary><form onSubmit={event => {event.preventDefault(); void practice.categoryAction('create', practice.categoryName.trim());}}>
            <input aria-label="分类名称" placeholder="输入分类名称" maxLength={80} value={practice.categoryName ?? ''} onChange={event => practice.setCategoryName(event.target.value)} />
            <button disabled={practice.categoryBusy || !practice.categoryName?.trim()} type="submit">新建分类</button>
            {selected && <><button type="button" disabled={practice.categoryBusy || !practice.categoryName?.trim()} onClick={() => void practice.categoryAction('rename', selected)}>重命名当前分类</button>
            <button type="button" disabled={practice.categoryBusy} onClick={() => {if (window.confirm(`删除分类“${selected}”？其中的题目将移回未分类，复习记录保留。`)) void practice.categoryAction('delete', selected);}}>删除当前分类</button></>}
          </form><small>分类属于当前教材。删除分类时保留题目和复习记录。</small></details>
          {practice.categoryError && <div className="error" role="alert">{practice.categoryError}</div>}
        </section>
        <section className="practice-navigation" aria-label="快速查找题目">
          <input type="search" aria-label="搜索题目或PDF页码" placeholder="搜索题干、PDF页码或第几题" value={query} onChange={event => setQuery(event.target.value)}/>
          <div><span role="status">{visibleCards.length} / {flashcards.length} 题</span><span className="practice-view-toggle" role="group" aria-label="题目显示方式">
            <button type="button" aria-pressed={compact} onClick={() => setCompact(true)}>简要列表</button>
            <button type="button" aria-pressed={!compact} onClick={() => setCompact(false)}>完整题目</button>
          </span></div>
        </section>
        <div className={`flashcard-list ${compact ? 'compact-question-list' : ''}`}>
          {visibleCards.map(card => <article className={`flashcard ${card.mastered ? 'mastered' : ''}`} key={card.id} onClick={() => {onOpenCard(card.id);}}>
            <div className="flashcard-meta"><span>第 {positions.get(card.id)} 题 · {card.page_number ? `第 ${card.page_number} 页` : '知识卡片'} · 复习 {card.review_count || 0} 次</span><span><button onClick={event => {event.stopPropagation(); void editCard(card);}}>编辑</button><button onClick={event => {event.stopPropagation(); void removeFlashcard(card.id);}}>删除</button></span></div>
            <label className="flashcard-category" onClick={event => event.stopPropagation()}>移动到分类
              <select aria-label="移动到分类" value={card.category || ''} disabled={practice.categoryBusy} onChange={event => void practice.categoryAction('move', event.target.value, card.id)}>
                <option value="">未分类</option>{categories.map(category => <option key={category.name} value={category.name}>{category.name}</option>)}
              </select>
            </label>
            <button type="button" className="flashcard-question card-source-text" title={compact ? card.question : undefined}>{compact ? brief(card.question) : formatCardQuestion(card.question)}</button>
            <small>{card.mastered ? '✓ 已掌握 · 点击打开题目' : '点击打开题目与答案'}</small>
          </article>)}
          {flashcards.length > 0 && !visibleCards.length && <p className="assistant-welcome">{search ? '没有匹配的题目，可修改搜索内容或切换分类。' : '此分类暂无题目。切换到全部题目，可在每道题上选择移入此分类。'}</p>}
          {!flashcards.length && <div className="assistant-welcome"><span>◇</span><p>点击阅读器顶部“框选”，圈住一道或多道题目，系统会自动识别全部问题并生成答案。</p></div>}
        </div>
        {(practice.generationError || error) && <div className="error" role="alert">{practice.generationError || error}</div>}
      </div>;
}
