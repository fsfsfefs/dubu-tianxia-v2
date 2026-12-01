import {test} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {JSDOM} from 'jsdom';
const dom=new JSDOM('<html><body></body></html>',{url:'http://localhost/'});
for(const key of ['window','document','HTMLElement','CustomEvent']) globalThis[key]=key==='window'?dom.window:key==='document'?dom.window.document:dom.window[key];
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
class Pointer extends dom.window.MouseEvent {constructor(type,init){super(type,init);Object.defineProperty(this,'pointerType',{value:init.pointerType});Object.defineProperty(this,'pointerId',{value:init.pointerId});}}
dom.window.PointerEvent=Pointer;
const {render,fireEvent,cleanup,act}=await import('@testing-library/react');
const {DraftPdfSheet}=await import('../.tmp/tests/features/overview/DraftPdfSheet.js');
const wait=()=>act(()=>new Promise(resolve=>setTimeout(resolve,700)));
const ink={id:'draft',highlights:[],loaded:false,tools:{annotationTool:null},annotations:{setAnnotationDraft(){}}};
const pdf={getPage:async()=>({getViewport:()=>({width:600,height:800}),render:()=>({promise:Promise.resolve(),cancel(){}})})};
dom.window.HTMLElement.prototype.setPointerCapture=function(){};
function setup(links=[],onResizeLink){let saved;const view=render(React.createElement(DraftPdfSheet,{pdf,number:1,aspect:.75,renderWidth:600,visible:true,links,editing:false,ink,onAspect(){},onPlace(){},onResizeLink,onJump(){throw Error('unexpected jump');},onEditLink(rect,link){saved={rect,link};}}));const sheet=view.container.firstChild;sheet.getBoundingClientRect=()=>({left:0,top:0,width:600,height:800});return {view,sheet,get saved(){return saved;}};}
const touch={pointerType:'touch',pointerId:1,clientX:100,clientY:200,button:0};
test('long press opens add menu and passes a positioned rectangle',async()=>{const t=setup();fireEvent.pointerDown(t.sheet,touch);await wait();fireEvent.pointerUp(t.sheet,touch);fireEvent.click(t.view.getByText('添加跳转按钮'));assert.equal(t.saved.rect.x,100/600);assert.equal(t.saved.rect.y,.25);cleanup();});
test('movement and second finger cancel pending long press',async()=>{for(const cancel of [()=>fireEvent.pointerMove(window,{...touch,clientX:150}),()=>fireEvent.pointerDown(window,{...touch,pointerId:2})]){const t=setup();fireEvent.pointerDown(t.sheet,touch);cancel();await wait();assert.equal(t.view.queryByRole('dialog'),null);cleanup();}});
test('long press existing link opens its size editor without jumping',async()=>{const link={id:'l1',page:3,label:'原文',anchor:1,rect:{x:.1,y:.1,width:.2,height:.1}};const t=setup([link]);fireEvent.pointerDown(t.view.getByText('原文'),touch);await wait();fireEvent.pointerUp(t.sheet,touch);fireEvent.click(t.view.getByText('编辑跳转按钮 / 调整大小'));assert.equal(t.saved.link.id,'l1');assert.deepEqual(t.saved.rect,link.rect);cleanup();});

test('mouse, pen and touch resize on release; cancellation leaves the stored link unchanged',async()=>{
 for(const pointerType of ['mouse','pen','touch']){
  const original={x:.1,y:.1,width:.2,height:.1}; const link={id:'size',page:2,label:'跳转',anchor:1,rect:original}; const calls=[];
  const t=setup([link],async(link,rect)=>{calls.push({link,rect});});
  const handle=t.view.getByRole('button',{name:'调整跳转按钮大小：跳转'});
  const start={pointerType,pointerId:7,clientX:180,clientY:160,button:0};
  fireEvent.pointerDown(handle,start);fireEvent.pointerMove(handle,{...start,clientX:300,clientY:240});
  assert.equal(calls.length,0);fireEvent.pointerUp(handle,{...start,clientX:300,clientY:240});
  assert.equal(calls.length,1);assert.ok(Math.abs(calls[0].rect.width-.4)<.001);assert.equal(calls[0].rect.height,.2);
  assert.deepEqual(link.rect,original);
  fireEvent.pointerDown(handle,start);fireEvent.pointerMove(handle,{...start,clientX:9999});fireEvent.pointerCancel(handle,start);
  assert.equal(calls.length,1);await act(()=>Promise.resolve());cleanup();
 }
});
