import {test, afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import React from 'react';
import {JSDOM} from 'jsdom';
// Only isolate PDF rendering/OCR; test the real editor, API requests and controls.
registerHooks({resolve(specifier, context, next) {
 if (context.parentURL?.endsWith('/features/outline/OutlineEditor.js')) {
  if (specifier.includes('OutlinePreview')) return {url:'data:text/javascript,export default function Preview(){return null}',shortCircuit:true};
  if (specifier.includes('chapterSummary')) return {url:'data:text/javascript,export async function collectChapterSource(){}',shortCircuit:true};
 }
 return next(specifier, context);
}});
const dom=new JSDOM('<html><body></body></html>',{url:'http://localhost/'});
globalThis.window=dom.window;globalThis.document=dom.window.document;globalThis.HTMLElement=dom.window.HTMLElement;globalThis.IS_REACT_ACT_ENVIRONMENT=true;
const {render,fireEvent,waitFor,cleanup}=await import('@testing-library/react');
const {OutlineEditor}=await import('../.tmp/tests/features/outline/OutlineEditor.js');
const previous=globalThis.fetch;
afterEach(()=>{cleanup();globalThis.fetch=previous;});

test('generated out-of-order rows are visible, sortable and explicitly saved after review',async()=>{
 const rows=[{title:'后章',page:3,depth:0},{title:'先章',page:1,depth:0},{title:'同页小节',page:1,depth:1}];
 const metadata={outline:[],source:'none',page_count:4,revision:'original'};
 const saves=[],opened=[];let generates=0,closed=0;
 globalThis.fetch=async(url,options={})=>{
  if(url==='/api/model-profiles')return {ok:true,json:async()=>({profiles:[{id:'test',name:'Test',model:'fake'}]})};
  if(url.endsWith('/outline/generate')){generates++;return {ok:true,json:async()=>({...metadata,outline:rows,source:'ai-draft',message:'草稿需要校对'})};}
  if(url.endsWith('/outline') && options.method==='PUT') {const body=JSON.parse(options.body);saves.push(body);return {ok:true,json:async()=>({...metadata,outline:body.outline,source:'import'})};}
  if(url.endsWith('/outline'))return {ok:true,json:async()=>metadata};
  throw Error('Unexpected request: '+url);
 };
 const ui=render(React.createElement(OutlineEditor,{documentId:'book',onClose(){closed++;},onSaved:items=>opened.push(items)}));
 const generate=ui.getByRole('button',{name:'AI生成目录草稿'});
 await waitFor(()=>assert.equal(generate.disabled,false));fireEvent.click(generate);
 await waitFor(()=>assert.equal(ui.getByRole('textbox',{name:'第1项标题'}).value,'后章'));
 assert.ok(ui.getByText(/第2项：页码早于上一项/));
 assert.equal(ui.getByRole('button',{name:'保存校对目录'}).disabled,true);
 assert.equal(saves.length,0);assert.equal(generates,1);
 fireEvent.click(ui.getByRole('button',{name:'按PDF页码排序'}));
 assert.equal(ui.getByRole('textbox',{name:'第1项标题'}).value,'先章');
 assert.equal(ui.getByRole('textbox',{name:'第2项标题'}).value,'同页小节');
 const save=ui.getByRole('button',{name:'保存校对目录'});assert.equal(save.disabled,false);fireEvent.click(save);
 await waitFor(()=>assert.equal(closed,1));
 assert.equal(saves.length,1);assert.equal(saves[0].expected_revision,'original');
 assert.deepEqual(saves[0].outline,[rows[1],rows[2],rows[0]]);assert.deepEqual(opened[0],saves[0].outline);
});

