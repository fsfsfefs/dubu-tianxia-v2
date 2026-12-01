import {test, afterEach} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {JSDOM} from 'jsdom';
const dom = new JSDOM('<html><body></body></html>', {url: 'http://localhost/'});
globalThis.window = dom.window; globalThis.document = dom.window.document;
globalThis.HTMLElement = dom.window.HTMLElement; globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const {render, fireEvent, cleanup} = await import('@testing-library/react');
const {PracticeWorkspace} = await import('../.tmp/tests/features/practice/PracticeWorkspace.js');
const {AssistantDock} = await import('../.tmp/tests/features/assistant/AssistantDock.js');
const {usePanelLayout} = await import('../.tmp/tests/features/assistant/usePanelLayout.js');
afterEach(() => {cleanup(); window.localStorage.clear();});
const long = '概念间的关系：' + '这里有很长的题干和选项。'.repeat(30);
const cards = [{id:'one',document_id:'book',question:long,answer:'完整答案',page_number:12,review_count:4},
  {id:'two',document_id:'book',question:'逻辑判断题',answer:'B',page_number:65,category:'错题'}];
const practice = {flashcards:cards,categories:[{name:'错题'}],manualQuestion:'',manualAnswer:'',manualExplanation:'',categoryFilter:'all'};
test('compact question finder searches page, stem and stable number and restores full text', () => {
  const opened=[]; const ui=render(React.createElement(PracticeWorkspace,{practice,canGenerate:false,busy:false,error:'',onOpenCard:id=>opened.push(id)}));
  assert.equal(ui.getByRole('button',{name:'简要列表'}).getAttribute('aria-pressed'),'true');
  assert.equal(ui.queryByText(long),null);
  const search=ui.getByRole('searchbox',{name:'搜索题目或PDF页码'});
  for (const value of ['65','PDF 65','第65页','逻辑判断']) {
    fireEvent.change(search,{target:{value}});
    assert.ok(ui.getByText('逻辑判断题')); assert.equal(ui.queryByTitle(long),null);
  }
  fireEvent.click(ui.getByText('逻辑判断题')); assert.deepEqual(opened,['two']);
  fireEvent.change(search,{target:{value:'第1题'}}); assert.equal(ui.queryByText('逻辑判断题'),null); assert.ok(ui.getByTitle(long));
  fireEvent.change(search,{target:{value:''}});
  fireEvent.click(ui.getByRole('button',{name:'完整题目'})); assert.ok(ui.getByText(long));
  assert.equal(window.localStorage.getItem('reader-practice-card-view'),'full');
  ui.unmount();
  const again=render(React.createElement(PracticeWorkspace,{practice,canGenerate:false,busy:false,error:'',onOpenCard(){}}));
  assert.equal(again.getByRole('button',{name:'完整题目'}).getAttribute('aria-pressed'),'true');
  again.rerender(React.createElement(PracticeWorkspace,{practice:{...practice,categoryFilter:'category:错题'},canGenerate:false,busy:false,error:'',onOpenCard(){}}));
  assert.equal(again.queryByText(long),null); assert.ok(again.getByText('逻辑判断题'));
});
test('one practice control hides mode, model and generation tools, remembers it and retains cancellation', () => {
  let cancelled=0;
  function View() {
    const layout=usePanelLayout();
    return React.createElement(AssistantDock,{layout,practice:{...practice,recognizing:true,cancelGeneration(){cancelled++;}},noteBrowsing:{},conversation:{},
      notesController:{notes:[],noteSearch:''},config:{panelMode:'cards',profiles:[],activeProfile:'model',excerpt:'题目',busy:false,error:'',setAssistantOpen(){},setSettingsOpen(){},setFloatingCardId(){},setFloatingCardOffset(){}}});
  }
  const ui=render(React.createElement(View));
  assert.ok(ui.getByRole('button',{name:'模型配置'})); assert.ok(ui.getByText('框选自动识题'));
  fireEvent.click(ui.getByRole('button',{name:'收起练习工具 ▴'}));
  assert.equal(ui.queryByRole('button',{name:'模型配置'}),null); assert.equal(ui.queryByText('框选自动识题'),null); assert.equal(ui.queryByText('手动补充卡片'),null);
  assert.ok(ui.getByRole('searchbox',{name:'搜索题目或PDF页码'}));
  fireEvent.click(ui.getByRole('button',{name:'取消等待'})); assert.equal(cancelled,1);
  ui.unmount(); const again=render(React.createElement(View));
  assert.ok(again.getByRole('button',{name:'展开练习工具 ▾'})); assert.equal(again.queryByText('框选自动识题'),null);
  fireEvent.click(again.getByRole('button',{name:'展开练习工具 ▾'})); assert.ok(again.getByText('框选自动识题'));
});
