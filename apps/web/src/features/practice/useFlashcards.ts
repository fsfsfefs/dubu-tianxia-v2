import {useEffect, useRef, useState} from 'react';
import type {Dispatch, SetStateAction} from 'react';
import {listFlashcardCategories, changeFlashcardCategory, moveFlashcard, type FlashcardCategory, createFlashcard, deleteFlashcard, generateFlashcards, reviewFlashcard, updateFlashcard,
  type DocumentRecord, type Flashcard} from '../../api';
import {useDocumentScope} from '../../shared/useDocumentScope';

type Options = {
  activeDocument: DocumentRecord | null; activeProfile: string; currentPage: number; excerpt: string;
  busy: boolean; setBusy: Dispatch<SetStateAction<boolean>>; setError: (message: string) => void;
};
export function useFlashcards({activeDocument, activeProfile, currentPage, excerpt, busy, setBusy, setError}: Options) {
  const [flashcards, setFlashcards] = useState<Flashcard[]>([]);
  const [manualQuestion, setManualQuestion] = useState('');
  const [manualAnswer, setManualAnswer] = useState('');
  const [manualExplanation, setManualExplanation] = useState('');
  const [floatingCardId, setFloatingCardId] = useState<string | null>(null);
  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [recognizedCardCount, setRecognizedCardCount] = useState(0);
  const capture = useDocumentScope(activeDocument?.id);
  const [categories, setCategories] = useState<FlashcardCategory[]>([]);
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [categoryName, setCategoryName] = useState('');
  const [categoryError, setCategoryError] = useState('');
  const [categoryBusy, setCategoryBusy] = useState(false);
  const categoryRequest = useRef<object | null>(null);
  const categoryRevision = useRef(0);
  useEffect(() => {
    const valid = capture();
    setCategories([]); setCategoryFilter('all'); setCategoryName(''); setCategoryError('');
    categoryRequest.current = null; setCategoryBusy(false);
    const revision = ++categoryRevision.current;
    if (activeDocument) void listFlashcardCategories(activeDocument.id).then(items => {
      if (valid() && revision === categoryRevision.current) setCategories(items);
    }).catch(error => {if (valid() && revision === categoryRevision.current) setCategoryError(error instanceof Error ? error.message : '分类读取失败');});
  }, [activeDocument?.id]);
  const categoryAction = async (action: 'create' | 'rename' | 'delete' | 'move', name: string, cardId?: string) => {
    if (!activeDocument || categoryRequest.current) return;
    const valid = capture(); const token = {}; categoryRequest.current = token;
    ++categoryRevision.current; setCategoryBusy(true); setCategoryError('');
    try {
      if (action === 'move') {
        const updated = await moveFlashcard(activeDocument.id, cardId!, name);
        if (valid()) setFlashcards(items => items.map(item => item.id === cardId ? {...item, category: updated.category} : item));
      } else {
        const updated = await changeFlashcardCategory(activeDocument.id, action, name, action === 'rename' ? categoryName.trim() : undefined);
        if (!valid()) return;
        if (action === 'create') {
          setCategories(items => [...items, updated]); setCategoryFilter('category:' + updated.name);
        } else {
          const replacement = action === 'rename' ? updated.name : '';
          setCategories(items => action === 'rename' ? items.map(item => item.name === name ? updated : item) : items.filter(item => item.name !== name));
          setFlashcards(items => items.map(item => item.category === name ? {...item, category: replacement} : item));
          setCategoryFilter('category:' + replacement);
        }
        setCategoryName('');
      }
    } catch (error) {if (valid()) setCategoryError(error instanceof Error ? error.message : '分类保存失败');}
    finally {if (valid() && categoryRequest.current === token) {categoryRequest.current = null; setCategoryBusy(false);}}
  };
  const generation = useRef<AbortController | null>(null);
  const [recognizing, setRecognizing] = useState(false);
  const [generationElapsed, setGenerationElapsed] = useState(0);
  const [generationError, setGenerationError] = useState('');
  const started = useRef(0);
  useEffect(() => {
    if (!recognizing) return;
    const timer = setInterval(() => setGenerationElapsed(Math.floor((Date.now() - started.current) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [recognizing]);
  const editing = useRef(editingCardId);
  editing.current = editingCardId;
  useEffect(() => {
    setFlashcards([]); setFloatingCardId(null); setRecognizedCardCount(0); setManualQuestion(''); setManualAnswer('');
    setEditingCardId(null); setManualExplanation('');
    generation.current = null; setBusy(false); setRecognizing(false); setGenerationElapsed(0); setGenerationError('');
    return () => {generation.current?.abort(); generation.current = null;};
  }, [activeDocument?.id]);
  useEffect(() => {
    if (editingCardId && editingCardId !== floatingCardId) setEditingCardId(null);
  }, [editingCardId, floatingCardId]);

  const makeFlashcardsFromExcerpt = async (sourceText: string, page: number) => {
    if (!activeDocument || !activeProfile || !sourceText.trim() || busy || generation.current) return;
    const valid = capture(); const token = new AbortController(); generation.current = token;
    let timedOut = false;
    const deadline = setTimeout(() => {timedOut = true; token.abort();}, 310000);
    started.current = Date.now(); setRecognizing(true); setGenerationElapsed(0); setGenerationError('');
    setBusy(true); setError('');
    try {
      const created = await generateFlashcards(activeDocument.id, {profile_id: activeProfile, page_number: page, excerpt: sourceText.trim()}, token.signal);
      if (!valid() || generation.current !== token || token.signal.aborted) return;
      setFlashcards(items => [...created, ...items]); setRecognizedCardCount(created.length);
      if (created[0] && !editing.current) setFloatingCardId(created[0].id);
    } catch (error) {
      if (valid() && generation.current === token) {
        const message = timedOut ? '识题等待超时，请检查模型连接或减少单次框选的题目后重试。' : error instanceof Error ? error.message : '卡片生成失败';
        setGenerationError(message); setError(message);
      }
    } finally {
      clearTimeout(deadline);
      if (valid() && generation.current === token) {generation.current = null; setBusy(false); setRecognizing(false);}
    }
  };
  const cancelGeneration = () => {
    generation.current?.abort(); generation.current = null;
    setRecognizing(false); setBusy(false); setGenerationError('已取消本次识题等待。');
  };
  const removeFlashcard = async (id: string) => {
    if (!activeDocument) return;
    const valid = capture();
    try {await deleteFlashcard(activeDocument.id, id); if (valid()) {setFlashcards(items => items.filter(item => item.id !== id)); setFloatingCardId(current => current === id ? null : current); setEditingCardId(current => current === id ? null : current);}}
    catch (error) {if (valid()) setError(error instanceof Error ? error.message : '删除失败');}
  };
  const addManualCard = async () => {
    if (!activeDocument || !manualQuestion.trim() || !manualAnswer.trim()) return;
    const valid = capture();
    try {
      const card = await createFlashcard(activeDocument.id, {page_number: currentPage, source_excerpt: excerpt.trim(), question: manualQuestion.trim(), answer: manualAnswer.trim(), explanation: manualExplanation.trim()});
      if (valid()) {setFlashcards(items => [card, ...items]); setManualQuestion(''); setManualAnswer(''); setManualExplanation('');}
    } catch (error) {if (valid()) setError(error instanceof Error ? error.message : '卡片保存失败');}
  };
  const markCard = async (card: Flashcard, mastered: boolean) => {
    if (!activeDocument) return;
    const valid = capture();
    try {
      const updated = await reviewFlashcard(activeDocument.id, card.id, mastered);
      if (valid()) setFlashcards(items => items.map(item => item.id === card.id && updated.review_count >= item.review_count
        ? {...item, review_count: updated.review_count, mastered: updated.mastered, last_reviewed_at: updated.last_reviewed_at} : item));
    }
    catch (error) {if (valid()) setError(error instanceof Error ? error.message : '复习状态保存失败');}
  };
  const editCard = (card: Flashcard) => {
    setFloatingCardId(card.id);
    setEditingCardId(card.id);
  };
  const saveCard = async (id: string, question: string, answer: string, explanation: string) => {
    if (!activeDocument) return;
    const valid = capture();
    const updated = await updateFlashcard(activeDocument.id, id, question.trim(), answer.trim(), explanation.trim());
    if (!valid()) return;
    setFlashcards(items => items.map(item => item.id === id
      ? {...item, question: updated.question, answer: updated.answer, explanation: updated.explanation} : item));
    setEditingCardId(current => current === id ? null : current);
  };
  return {categories, categoryFilter, setCategoryFilter, categoryName, setCategoryName, categoryBusy, categoryError, categoryAction, recognizing, generationElapsed, generationError, cancelGeneration, flashcards, setFlashcards, manualQuestion, setManualQuestion, manualAnswer, setManualAnswer, manualExplanation, setManualExplanation,
    floatingCardId, setFloatingCardId, recognizedCardCount, setRecognizedCardCount, makeFlashcardsFromExcerpt,
    makeFlashcards: () => makeFlashcardsFromExcerpt(excerpt, currentPage), removeFlashcard, addManualCard, markCard, editCard, editingCardId, setEditingCardId, saveCard};
}
