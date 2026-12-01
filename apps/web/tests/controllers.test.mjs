import {test, afterEach} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {JSDOM} from 'jsdom';
const dom = new JSDOM('<!doctype html><html><body></body></html>', {url: 'http://localhost/'});
globalThis.window = dom.window; globalThis.document = dom.window.document;
globalThis.HTMLElement = dom.window.HTMLElement; globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const {render, renderHook, fireEvent, act, cleanup, waitFor} = await import('@testing-library/react');
const {useConversation} = await import('../.tmp/tests/features/assistant/useConversation.js');
const {useFlashcards} = await import('../.tmp/tests/features/practice/useFlashcards.js');
const {useDocumentLearningData} = await import('../.tmp/tests/shared/useDocumentLearningData.js');
const {LibraryHome} = await import('../.tmp/tests/features/library/LibraryHome.js');
const {PracticeWorkspace} = await import('../.tmp/tests/features/practice/PracticeWorkspace.js');
const {FloatingQuestion} = await import('../.tmp/tests/features/practice/FloatingQuestion.js');
afterEach(cleanup);

const book = {id: 'A', title: '教材A', byte_size: 100, folder_id: null, created_at: ''};
const other = {...book, id: 'B', title: '教材B', folder_id: 'folder'};
const deferred = () => {let resolve, reject; const promise = new Promise((yes, no) => {resolve = yes; reject = no;}); return {promise, resolve, reject};};
const options = doc => ({activeDocument: doc, documents: [book, other], activeProfile: 'model', profiles: [], excerpt: '原文', currentPage: 3,
  chapterSummaries: [], master: false, includeCurrentExcerpt: true, multiBookMode: false, selectedBookIds: [], useWebVerification: false, deepAnswer: false,
  onNoteSaved() {}, setError() {}});
function useChat(doc, dependencies, overrides = {}) {
  const [busy, setBusy] = React.useState(false);
  return {...useConversation({...options(doc), ...overrides, busy, setBusy}, dependencies), busy};
}

test('excerpt chat streams to Assistant and preserves page/source parameters', async () => {
  let sent;
  const dependencies = {ensureIndex() {throw Error('excerpt must not index');}, async stream(payload, delta) {sent = payload; delta('结论'); delta('与依据');}};
  const hook = renderHook(() => useChat(book, dependencies));
  await act(async () => {await hook.result.current.runAsk('问题');});
  assert.equal(sent.excerpt, '原文'); assert.equal(sent.page_number, 3); assert.equal(sent.persist_history, false);
  assert.equal(hook.result.current.assistantMessages.at(-1).content, '结论与依据');
  assert.equal(hook.result.current.messages.length, 0); assert.equal(hook.result.current.busy, false);
});

test('late A responses cannot overwrite a later A visit or finish its new request', async () => {
  const calls = [];
  const dependencies = {ensureIndex() {throw Error('not used');}, stream(...args) {const done = deferred(); calls.push({args, done}); return done.promise;}};
  const hook = renderHook(({doc}) => useChat(doc, dependencies), {initialProps: {doc: book}});
  let oldRequest, newRequest;
  act(() => {oldRequest = hook.result.current.runAsk('旧问题');});
  hook.rerender({doc: other}); hook.rerender({doc: book});
  act(() => {newRequest = hook.result.current.runAsk('新问题');});
  assert.equal(calls[0].args[2].aborted, true);
  await act(async () => {
    calls[0].args[1]('过期正文'); calls[0].args[3]([{content: 'old'}], {indexed_pages: 1});
    calls[0].args[4]({warning: 'old'}, true); calls[0].args[5]([{title: 'old'}]);
    calls[0].args[6]({stage: 'old', message: 'old'}); calls[0].done.resolve(); await oldRequest;
  });
  assert.equal(hook.result.current.busy, true); assert.deepEqual(hook.result.current.ragSources, []);
  assert.deepEqual(hook.result.current.webSources, []); assert.equal(hook.result.current.citationVerification, null);
  assert.equal(hook.result.current.assistantMessages[0].content, '新问题');
  assert.equal(hook.result.current.assistantMessages[1].content, '');
  await act(async () => {calls[1].args[1]('新回答'); calls[1].done.resolve(); await newRequest;});
  assert.equal(hook.result.current.assistantMessages[1].content, '新回答'); assert.equal(hook.result.current.busy, false);
});

test('cancel during indexing aborts the signal and prevents any later model call', async () => {
  const done = deferred(); let signal, streamed = 0;
  const dependencies = {ensureIndex(id, progress, passed) {signal = passed; return done.promise;}, async stream() {streamed++;}};
  const hook = renderHook(() => useChat(book, dependencies, {includeCurrentExcerpt: false}));
  let request; act(() => {request = hook.result.current.runAsk('全文问题');});
  act(() => hook.result.current.cancelAsk());
  assert.equal(signal.aborted, true); assert.equal(hook.result.current.busy, false);
  assert.equal(hook.result.current.agentEvents.at(-1).stage, 'cancelled');
  await act(async () => {done.resolve({indexedPages: 1, totalPages: 1}); await request;});
  assert.equal(streamed, 0);
});

test('unmount aborts active chat and ignores late errors', async () => {
  const done = deferred(); let signal; const errors = [];
  const hook = renderHook(() => useChat(book, {ensureIndex() {}, stream(payload, delta, passed) {signal = passed; return done.promise;}}, {setError: error => {if (error) errors.push(error);}}));
  let request; act(() => {request = hook.result.current.runAsk('question');});
  hook.unmount(); assert.equal(signal.aborted, true);
  await act(async () => {done.reject(new Error('late failure')); await request;});
  assert.deepEqual(errors, []);
});

test('card generation rejects duplicate submissions and ignores an older book visit', async () => {
  const previous = globalThis.fetch; const calls = [];
  globalThis.fetch = url => {if (url.endsWith('/flashcard-categories')) return Promise.resolve({ok: true, json: async () => ({categories: []})}); const done = deferred(); calls.push(done); return done.promise;};
  try {
    const hook = renderHook(({doc}) => {
      const [busy, setBusy] = React.useState(false);
      return {...useFlashcards({activeDocument: doc, activeProfile: 'model', currentPage: 1, excerpt: '题目', busy, setBusy, setError() {}}), busy};
    }, {initialProps: {doc: book}});
    let oldRequest, newRequest;
    act(() => {oldRequest = hook.result.current.makeFlashcards(); hook.result.current.makeFlashcards();});
    assert.equal(calls.length, 1);
    hook.rerender({doc: other}); hook.rerender({doc: book});
    act(() => {newRequest = hook.result.current.makeFlashcards();});
    await act(async () => {calls[0].resolve({ok: true, json: async () => ({flashcards: [{id: 'old'}]})}); await oldRequest;});
    assert.deepEqual(hook.result.current.flashcards, []); assert.equal(hook.result.current.busy, true);
    const cards = Array.from({length: 12}, (_, i) => ({id: String(i), question: `题目${i}`, answer: '答案'}));
    await act(async () => {calls[1].resolve({ok: true, json: async () => ({flashcards: cards})}); await newRequest;});
    assert.equal(hook.result.current.flashcards.length, 12); assert.equal(hook.result.current.recognizedCardCount, 12);
    assert.equal(hook.result.current.floatingCardId, '0'); assert.equal(hook.result.current.busy, false);
  } finally {globalThis.fetch = previous;}
});

test('book learning data ignores all late results from an older visit', async () => {
  const previous = globalThis.fetch; const requests = []; const loaded = [];
  globalThis.fetch = url => {const done = deferred(); requests.push({url, done}); return done.promise;};
  try {
    const hook = renderHook(({id}) => useDocumentLearningData(id, {reset() {}, loaded: data => loaded.push(data), error() {throw Error('unexpected');}}), {initialProps: {id: 'A'}});
    hook.rerender({id: 'B'}); hook.rerender({id: 'A'});
    const finish = group => group.forEach(({done}) => done.resolve({ok: true, json: async () => ({messages: [], notes: [], flashcards: [], summaries: []})}));
    await act(async () => {finish(requests.slice(0, 8));});
    assert.equal(loaded.length, 0);
    await act(async () => {finish(requests.slice(8));});
    assert.equal(loaded.length, 1);
    hook.unmount();
  } finally {globalThis.fetch = previous;}
});

test('library filters books and routes open/move/folder actions without changing the UI contract', () => {
  const actions = [];
  const props = {activeDocument: book, currentPage: 3, notesCount: 1, masteredCount: 2, documents: [book, other], folders: [{id: 'folder', name: '学习', document_count: 1}], selectedFolderId: 'unfiled',
    browsing: {opened: {}, view: 'list', setView() {}, recordOpened() {}},
    setSelectedFolderId: id => actions.push(['folder', id]), enterReader: doc => actions.push(['read', doc.id]), onImport() {}, openBook: doc => actions.push(['open', doc.id]),
    renameBook() {}, removeBook() {}, moveBookToFolder: (doc, id) => actions.push(['move', doc.id, id]), addFolder() {}, editFolder() {}, removeFolder() {}};
  const ui = render(React.createElement(LibraryHome, props));
  assert.equal(ui.queryByRole('button', {name: '打开教材 教材B'}), null);
  fireEvent.click(ui.getByRole('button', {name: '打开教材 教材A'}));
  fireEvent.click(ui.container.querySelector('.library-book strong'));
  fireEvent.change(ui.getByLabelText('移动到'), {target: {value: 'folder'}});
  fireEvent.click(ui.getByRole('button', {name: /全部教材\s*2/}));
  assert.deepEqual(actions, [['open', 'A'], ['read', 'A'], ['move', 'A', 'folder'], ['folder', 'all']]);
});

test('practice view opens the selected question and floating navigation retains review/page callbacks', () => {
  const actions = []; const cards = [{id: 'one', question: '问题1', answer: '答案1', page_number: 7}, {id: 'two', question: '问题2', answer: '答案2', page_number: 8}];
  const practice = {flashcards: cards, recognizedCardCount: 2, makeFlashcards() {}, manualQuestion: '', setManualQuestion() {}, manualAnswer: '', setManualAnswer() {}, addManualCard() {}, editCard() {}, removeFlashcard() {},
    floatingCardId: 'one', setFloatingCardId: id => actions.push(['select', id]), markCard: (card, mastered) => actions.push(['review', card.id, mastered])};
  const ui = render(React.createElement(React.Fragment, null,
    React.createElement(PracticeWorkspace, {practice, canGenerate: false, busy: false, error: '', onOpenCard: id => actions.push(['open', id])}),
    React.createElement(FloatingQuestion, {practice, floatingCardOffset: {x: 0, y: 0}, beginFloatingCardDrag() {}, requestReaderPage: page => actions.push(['page', page])})));
  fireEvent.click(ui.getByText('问题2')); fireEvent.click(ui.getByRole('button', {name: '下一题'}));
  assert.equal(ui.getByRole('button', {name: '上一题'}).disabled, true);
  fireEvent.click(ui.getByRole('button', {name: '已掌握'})); fireEvent.click(ui.getByRole('button', {name: '回到原题'}));
  assert.deepEqual(actions, [['open', 'two'], ['select', 'two'], ['review', 'one', true], ['page', 7]]);
});


test('multi-book Master preserves selected scope, history mode and verification callbacks', async () => {
  const indexed = []; let sent;
  const dependencies = {async ensureIndex(id) {indexed.push(id); return {indexedPages: 2, totalPages: 2};},
    async stream(payload, delta, signal, sources, verification, web, progress) {
      sent = payload; delta('跨书回答'); sources([{document_id: 'B', page_number: 2, content: '依据'}], {document_count: 2});
      verification({method: 'local', warning: '', counts: {supported: 1}, checks: []}, false);
      web([{title: '外部资料', url: 'https://example.com', snippet: '摘要'}]);
      progress({stage: 'done', message: '完成', model_calls: 4, max_model_calls: 4});
    }};
  const hook = renderHook(() => useChat(book, dependencies, {includeCurrentExcerpt: false, multiBookMode: true,
    selectedBookIds: ['A', 'B'], master: true, useWebVerification: true, deepAnswer: true}));
  await act(async () => {await hook.result.current.runAsk('比较');});
  assert.deepEqual(indexed, ['A', 'B']); assert.deepEqual(sent.document_ids, ['A', 'B']);
  assert.equal(sent.persist_history, true); assert.equal(sent.use_agent, true); assert.equal(sent.use_web, true);
  assert.equal(hook.result.current.messages.at(-1).content, '跨书回答');
  assert.equal(hook.result.current.ragSources[0].document_id, 'B');
  assert.equal(hook.result.current.citationVerification.counts.supported, 1);
});

test('a completed fast response remains attached to its answer across batched sequential calls', async () => {
  const hook = renderHook(() => useChat(book, {ensureIndex() {}, async stream(payload, delta) {delta(payload.question + '的回答');}}));
  await act(async () => {await hook.result.current.runAsk('第一题'); await hook.result.current.runAsk('第二题');});
  assert.deepEqual(hook.result.current.assistantMessages.filter(item => item.role === 'assistant').map(item => item.content), ['第一题的回答', '第二题的回答']);
});

test('note results from a previous A visit do not clear the draft of a new A visit', async () => {
  const previous = globalThis.fetch; const done = deferred();
  globalThis.fetch = () => done.promise;
  try {
    const {useNotes} = await import('../.tmp/tests/features/notes/useNotes.js');
    const hook = renderHook(({doc}) => useNotes(doc, 1, '', () => {}), {initialProps: {doc: book}});
    act(() => hook.result.current.setNoteDraft('旧草稿'));
    let request; act(() => {request = hook.result.current.addNote();});
    hook.rerender({doc: other}); hook.rerender({doc: book});
    act(() => hook.result.current.setNoteDraft('新草稿'));
    await act(async () => {done.resolve({ok: true, json: async () => ({note: {id: 'old', content: '旧草稿'}})}); await request;});
    assert.equal(hook.result.current.noteDraft, '新草稿'); assert.deepEqual(hook.result.current.notes, []);
  } finally {globalThis.fetch = previous;}
});

test('summary source matching respects the chapter page range', async () => {
  const {locateSummarySources} = await import('../.tmp/tests/features/summary/sourceTrace.js');
  const results = locateSummarySources('虚拟内存', [{page_number: 1, text: '虚拟内存'}, {page_number: 5, text: '虚拟内存依靠页面置换。'}], 5, 8);
  assert.deepEqual(results.map(item => item.page), [5]); assert.match(results[0].snippet, /页面置换/);
});

test('image-only excerpt questions send attachments and preserve page context', async()=>{
 let sent;
 const dependencies={ensureIndex(){throw Error('must not index');}, async stream(payload,delta){sent=payload;delta('图片回答');}};
 const hook=renderHook(()=>useChat(book,dependencies,{excerpt:''}));
 const file=new window.File(['image-data'],'截图.png',{type:'image/png'});
 await act(async()=>{await hook.result.current.addImages([file]);});
 assert.equal(hook.result.current.images.length,1);
 await act(async()=>{await hook.result.current.runAsk('');});
 assert.equal(sent.images.length,1);
 assert.match(sent.images[0],/^data:image\/png;base64,/);
 assert.equal(sent.page_number,3);
 assert.equal(sent.use_rag,false);
 assert.match(sent.question,/附图/);
 assert.equal(hook.result.current.assistantMessages.at(-1).content,'图片回答');
 act(()=>hook.result.current.removeImage(0));
 assert.equal(hook.result.current.images.length,0);
});

test('image upload validates count, type and size before reading',async()=>{
 const errors=[];
 const hook=renderHook(()=>useChat(book,{ensureIndex(){},async stream(){}},{setError:message=>errors.push(message)}));
 for(const files of [
  [new window.File(['svg'],'test.svg',{type:'image/svg+xml'})],
  [new window.File([new Uint8Array(20*1024*1024+1)],'big.png',{type:'image/png'})],
  Array.from({length:5},()=>new window.File(['a'],'test.png',{type:'image/png'}))
 ]) await act(async()=>{await hook.result.current.addImages(files);});
 assert.equal(errors.length,3);
 assert.equal(hook.result.current.images.length,0);
});

test('pasted images attach to questions and are cleared when changing books',async()=>{
 const hook=renderHook(({doc})=>useChat(doc,{ensureIndex(){},async stream(){}}),{initialProps:{doc:book}});
 let prevented=false;
 await act(async()=>{hook.result.current.pasteImages({clipboardData:{files:[new window.File(['image'],'paste.png',{type:'image/png'})]},preventDefault(){prevented=true;}});
  await new Promise(resolve=>setTimeout(resolve,30));});
 assert.equal(prevented,true);
 assert.equal(hook.result.current.images.length,1);
 hook.rerender({doc:other});
 assert.equal(hook.result.current.images.length,0);
});

test('full-book and multi-book deep questions send images alongside retrieval flags', async()=>{
 for(const multiBookMode of [false,true]){
  let sent;const indexed=[];
  const dependencies={async ensureIndex(id){indexed.push(id);},async stream(payload,delta){sent=payload;delta('图文教材回答');}};
  const hook=renderHook(()=>useChat(book,dependencies,{includeCurrentExcerpt:false,multiBookMode,selectedBookIds:[book.id,other.id],deepAnswer:true,excerpt:''}));
  await act(async()=>{await hook.result.current.addImages([new window.File(['image'],'题目.png',{type:'image/png'})]);});
  assert.equal(hook.result.current.images.length,1);
  await act(async()=>{await hook.result.current.runAsk('');});
  assert.equal(sent.images.length,1);
  assert.equal(sent.use_rag,true);
  assert.equal(sent.use_agent,true);
  assert.deepEqual(sent.document_ids,multiBookMode?[book.id,other.id]:[book.id]);
  assert.deepEqual(indexed,sent.document_ids);
  hook.unmount();
 }
});


test('chat image upload accepts files above 3MB through the 20MB boundary',async()=>{
 const errors=[];
 const hook=renderHook(()=>useChat(book,{ensureIndex(){},async stream(){}},{setError:message=>{if(message)errors.push(message);}}));
 for(const size of [3*1024*1024+1,20*1024*1024]){
  await act(async()=>{await hook.result.current.addImages([new window.File([new Uint8Array(size)],'large.png',{type:'image/png'})]);});
 }
 assert.equal(hook.result.current.images.length,2);
 assert.equal(errors.length,0);
});


test('folder action menu escapes clipping, names its folder and closes after actions or Escape',async()=>{
 const {FolderActions}=await import('../.tmp/tests/features/library/FolderActions.js');
 const calls=[],folder={id:'folder-a',name:'学习分类',document_count:1};
 const view=render(React.createElement(FolderActions,{folder,onRename:item=>calls.push(['rename',item.id]),onDelete:item=>calls.push(['delete',item.id])}));
 const trigger=view.getByRole('button',{name:'学习分类 文件夹设置'});
 fireEvent.click(trigger);
 let menu=view.getByRole('menu',{name:'学习分类 文件夹操作'});
 assert.equal(menu.parentElement,document.body);
 assert.equal(document.activeElement,view.getByRole('menuitem',{name:'重命名'}));
 fireEvent.keyDown(menu,{key:'ArrowDown'});
 assert.equal(document.activeElement,view.getByRole('menuitem',{name:'删除文件夹'}));
 fireEvent.keyDown(menu,{key:'Escape'});
 assert.equal(view.queryByRole('menu'),null);assert.equal(document.activeElement,trigger);
 fireEvent.click(trigger);fireEvent.click(view.getByRole('menuitem',{name:'重命名'}));
 assert.equal(view.queryByRole('menu'),null);
 fireEvent.click(trigger);fireEvent.click(view.getByRole('menuitem',{name:'删除文件夹'}));
 assert.deepEqual(calls,[['rename','folder-a'],['delete','folder-a']]);
 assert.equal(view.queryByRole('menu'),null);
 fireEvent.click(trigger);fireEvent.pointerDown(document.body);
 assert.equal(view.queryByRole('menu'),null);
});


test('named chats save before new chat, restore history and do not use legacy persistence',async()=>{
 const previous=globalThis.fetch,oldPrompt=window.prompt;const records=[];let sent;
 globalThis.fetch=async(url,options={})=>{
  if(!String(url).includes('saved-chats'))throw Error('unexpected URL '+url);
  if(!options.method)return {ok:true,json:async()=>({chats:records})};
  const payload=JSON.parse(options.body);
  const id=options.method==='POST'?'chat-'+records.length:String(url).split('/').at(-1);
  const row={...payload,id,document_id:book.id,revision:options.method==='POST'?0:payload.revision+1};
  const index=records.findIndex(item=>item.id===id);if(index<0)records.push(row);else records[index]=row;
  return {ok:true,json:async()=>({chat:row})};
 };
 try{
  const hook=renderHook(()=>useChat(book,{ensureIndex(){},async stream(payload,delta){sent=payload;delta('第一段回答');}},{saveChats:true}));
  await waitFor(()=>assert.equal(hook.result.current.chatReady,true));
  await act(async()=>{await hook.result.current.runAsk('第一段问题');});
  await act(async()=>{await hook.result.current.saveChat();});
  assert.equal(sent.persist_history,false);assert.equal(records[0].messages.length,2);
  await act(async()=>{await hook.result.current.newChat();});
  assert.equal(hook.result.current.assistantMessages.length,0);assert.equal(records.length,2);
  window.prompt=()=> '章节讨论';await act(async()=>{await hook.result.current.renameChat();});
  assert.equal(records[1].title,'章节讨论');
  await act(async()=>{await hook.result.current.switchChat(records[0].id);});
  assert.equal(hook.result.current.assistantMessages[1].content,'第一段回答');
 }finally{globalThis.fetch=previous;window.prompt=oldPrompt;}
});

test('recognition cancellation aborts waiting and stale replies cannot finish a new request', async () => {
  const previous = globalThis.fetch;
  const requests = [];
  globalThis.fetch = (_url, options) => {const pending = deferred(); requests.push({pending, signal: options.signal}); return pending.promise;};
  try {
    const hook = renderHook(() => {const [busy, setBusy] = React.useState(false); return {...useFlashcards({activeDocument: book, activeProfile: 'model', currentPage: 1, excerpt: '题目', busy, setBusy, setError() {}}), busy};});
    let first, second;
    act(() => {first = hook.result.current.makeFlashcards();});
    assert.equal(hook.result.current.recognizing, true);
    act(() => hook.result.current.cancelGeneration());
    assert.equal(requests[0].signal.aborted, true); assert.equal(hook.result.current.busy, false);
    assert.match(hook.result.current.generationError, /取消/);
    act(() => {second = hook.result.current.makeFlashcards();});
    await act(async () => {requests[0].pending.resolve({ok: true, json: async () => ({flashcards: [{id: 'late'}]})}); await first;});
    assert.equal(hook.result.current.busy, true); assert.equal(hook.result.current.flashcards.length, 0);
    await act(async () => {requests[1].pending.resolve({ok: false, status: 504, json: async () => ({detail: '识题等待5分钟超时'})}); await second;});
    assert.equal(hook.result.current.recognizing, false); assert.match(hook.result.current.generationError, /5分钟超时/);
    hook.unmount();
  } finally {globalThis.fetch = previous;}
});


test('practice categories filter cards and moving does not open the question', async () => {
  const previous = globalThis.fetch; const moves = []; const opened = [];
  const cards = [{id: 'one', question: '问题1', answer: '答案', category: '', review_count: 3}, {id: 'two', question: '问题2', answer: '答案', category: '错题'}];
  globalThis.fetch = async (url, options) => {
    if (url.endsWith('/flashcard-categories')) return {ok: true, json: async () => ({categories: [{name: '错题', document_id: 'A'}]})};
    const category = JSON.parse(options.body).category; moves.push(category);
    return {ok: true, json: async () => ({flashcard: {...cards[0], category}})};
  };
  try {
    let current;
    function View() {
      const [busy, setBusy] = React.useState(false);
      const practice = useFlashcards({activeDocument: book, activeProfile: '', currentPage: 1, excerpt: '', busy, setBusy, setError() {}});
      current = practice;
      return React.createElement(PracticeWorkspace, {practice, canGenerate: false, busy, error: '', onOpenCard: id => opened.push(id)});
    }
    const ui = render(React.createElement(View));
    await waitFor(() => assert.equal(current.categories.length, 1));
    act(() => current.setFlashcards(cards));
    const select = ui.getAllByRole('combobox', {name: '移动到分类'})[0];
    fireEvent.click(select);
    fireEvent.change(select, {target: {value: '错题'}});
    await waitFor(() => assert.equal(current.flashcards[0].category, '错题'));
    assert.deepEqual(moves, ['错题']); assert.deepEqual(opened, []);
    assert.equal(current.flashcards[0].review_count, 3);
    fireEvent.change(ui.getByRole('combobox', {name: '筛选题目分类'}), {target: {value: 'category:'}});
    assert.equal(ui.queryByText('问题1'), null);
    fireEvent.change(ui.getByRole('combobox', {name: '筛选题目分类'}), {target: {value: 'category:错题'}});
    assert.ok(ui.getByText('问题1')); assert.ok(ui.getByText('问题2'));
  } finally {globalThis.fetch = previous;}
});
