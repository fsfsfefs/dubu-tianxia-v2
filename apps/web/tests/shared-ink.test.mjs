import {test,afterEach} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {JSDOM} from 'jsdom';
const dom=new JSDOM('<html><body></body></html>',{url:'http://localhost/'});
globalThis.window=dom.window;globalThis.document=dom.window.document;globalThis.HTMLElement=dom.window.HTMLElement;globalThis.localStorage=dom.window.localStorage;globalThis.IS_REACT_ACT_ENVIRONMENT=true;
const {render,fireEvent,cleanup}=await import('@testing-library/react');
const {SharedInkToolbar,useInkControl,useInkTarget}=await import('../.tmp/tests/features/reader/sharedInk.js');
afterEach(cleanup);
test('one toolbar shares tool settings and routes undo to the active original, summary or image',()=>{
 const calls=[];
 function Surface({id}){const [tool]=useInkControl('annotationTool');const activate=useInkTarget(id,{undo:()=>calls.push(id),depth:1});return React.createElement('button',{onClick:activate},id+':'+tool);}
 const ui=render(React.createElement(React.Fragment,null,...['original','summary','image'].map(id=>React.createElement(Surface,{id,key:id})),React.createElement(SharedInkToolbar)));
 fireEvent.click(ui.getByRole('button',{name:'手写工具'}));fireEvent.click(ui.getByRole('button',{name:'荧光笔',exact:true}));
 for(const id of ['original','summary','image'])assert.ok(ui.getByRole('button',{name:id+':marker'}));
 for(const id of ['summary','image','original']){fireEvent.click(ui.getByRole('button',{name:id+':marker'}));fireEvent.click(ui.getByRole('button',{name:'撤销 Ctrl+Z'}));}
 assert.deepEqual(calls,['summary','image','original']);assert.equal(ui.getAllByLabelText('通用标注工具').length,1);
 fireEvent.click(ui.getByRole('button',{name:'完成',exact:true}));assert.ok(ui.getByRole('button',{name:'手写工具'}));
});
