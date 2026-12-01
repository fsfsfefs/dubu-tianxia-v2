import {test,afterEach} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {JSDOM} from 'jsdom';
const dom=new JSDOM('<html><body></body></html>',{url:'http://localhost/'});
globalThis.window=dom.window;globalThis.document=dom.window.document;globalThis.HTMLElement=dom.window.HTMLElement;globalThis.localStorage=dom.window.localStorage;globalThis.IS_REACT_ACT_ENVIRONMENT=true;
Object.defineProperty(dom.window.HTMLElement.prototype,'clientHeight',{configurable:true,get(){return this.closest('[hidden]')?0:100;}});
Object.defineProperty(dom.window.HTMLElement.prototype,'clientWidth',{configurable:true,get(){return 100;}});
Object.defineProperty(dom.window.HTMLElement.prototype,'scrollHeight',{configurable:true,get(){return 2000;}});
Object.defineProperty(dom.window.HTMLElement.prototype,'scrollWidth',{configurable:true,get(){return 1000;}});
const observers=new Set();globalThis.ResizeObserver=class{constructor(fn){this.fn=fn;observers.add(fn);}observe(){}disconnect(){observers.delete(this.fn);}};
const {render,renderHook,fireEvent,cleanup,act}=await import('@testing-library/react');
const {ReaderSummaries}=await import('../.tmp/tests/features/reader/ReaderSummaries.js');
const {useSummaryScroll,writeMemory,readMemory}=await import('../.tmp/tests/features/reader/summaryMemory.js');
const {useChapterDrafts}=await import('../.tmp/tests/features/overview/chapterDrafts.js');
afterEach(()=>{cleanup();localStorage.clear();});
const summaries=[{chapter_key:'A:ch-one',title:'one',start_page:1,end_page:1,depth:0,content:'first'},{chapter_key:'A:ch-two',title:'two',start_page:2,end_page:2,depth:0,content:'second'}];
const props={documentId:'A',active:true,page:1,summaries,onJump(){},onClose(){},onPages(){},onOutline(){}};
test('summary chapter and scroll restore after closing, book changes and a fresh mount',()=>{
 let ui=render(React.createElement(ReaderSummaries,props));
 fireEvent.change(ui.getByLabelText('查看章节总结'),{target:{value:'A:ch-two'}});
 const host=ui.container.querySelector('.reader-summary-content');host.scrollTop=470;host.scrollLeft=40;fireEvent.scroll(host);
 ui.rerender(React.createElement(ReaderSummaries,{...props,active:false}));host.scrollTop=0;fireEvent.scroll(host);
 ui.rerender(React.createElement(ReaderSummaries,props));assert.equal(host.scrollTop,470);
 ui.unmount();ui=render(React.createElement(ReaderSummaries,{...props,page:1}));
 assert.equal(ui.getByLabelText('查看章节总结').value,'A:ch-two');assert.equal(ui.container.querySelector('.reader-summary-content').scrollTop,470);
});
test('async page dimensions retry restoration instead of overwriting the saved offset',()=>{
 writeMemory('async',{top:850,left:20});let extent=100;
 function Harness(){const ref=React.useRef(null);useSummaryScroll('async',ref,true);return React.createElement('div',{ref:e=>{ref.current=e;if(e)Object.defineProperty(e,'scrollHeight',{get:()=>extent});}},React.createElement('div'));}
 const ui=render(React.createElement(Harness));const host=ui.container.firstChild;
 fireEvent.scroll(host);assert.equal(readMemory('async',{}).top,850);
 extent=2000;act(()=>{for(const observer of observers)observer();});assert.equal(host.scrollTop,850);assert.equal(host.scrollLeft,20);
});
test('draft selection, page and zoom survive creating a new model instance',()=>{
 let hook=renderHook(()=>useChapterDrafts());act(()=>{hook.result.current.select('chapter','draft');hook.result.current.setPreviewPage('draft',7);hook.result.current.setPreviewZoom('draft',1.8);});hook.unmount();
 hook=renderHook(()=>useChapterDrafts());assert.equal(hook.result.current.selection.chapter,'draft');assert.equal(hook.result.current.previewPages.draft,7);assert.equal(hook.result.current.previewZooms.draft,1.8);
});
