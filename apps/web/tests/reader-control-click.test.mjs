import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const dom=new JSDOM('<html><body></body></html>',{url:'http://localhost/'});
for(const name of ['window','document','HTMLElement','Element','Event','localStorage'])globalThis[name]=name==='window'?dom.window:dom.window[name];
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
window.matchMedia=()=>({matches:true});
class Pointer extends dom.window.MouseEvent{constructor(type,init={}){super(type,{bubbles:true,cancelable:true,...init});for(const key of ['pointerId','pointerType','pressure'])Object.defineProperty(this,key,{value:init[key]??(key==='pointerId'?1:key==='pointerType'?'touch':.5)});}}
const {renderHook,cleanup}=await import('@testing-library/react');
const {useReaderZoom}=await import('../.tmp/tests/features/reader/useReaderZoom.js');
test('touch and pen controls inside a reader preserve down/up/click even with finger drift; background still pans',()=>{
 const root=document.createElement('div'),stage=document.createElement('div'),button=document.createElement('button');stage.append(button);root.append(stage);document.body.append(root);
 let captures=0,clicks=0;root.setPointerCapture=()=>captures++;root.releasePointerCapture=()=>{};root.hasPointerCapture=()=>false;button.addEventListener('click',()=>clicks++);
 root.getBoundingClientRect=()=>({left:0,top:0,width:500,height:500});
 const options={documentId:'test',enabled:true,zoom:1,setZoom(){},root:{current:root},stage:{current:stage},status:{current:null},touchWrites:false,regionMode:false,onTouchGesture(){}};
 const hook=renderHook(()=>useReaderZoom(options));
 function emit(target,type,init={}){const event=new Pointer(type,{pointerId:1,pointerType:'touch',button:0,buttons:1,clientX:100,clientY:100,...init});target.dispatchEvent(event);return event.defaultPrevented;}
 for(const pointerType of ['touch','pen','mouse']){
  assert.equal(emit(button,'pointerdown',{pointerType}),false);
  assert.equal(emit(button,'pointermove',{pointerType,clientX:110,clientY:108}),false);
  assert.equal(emit(button,'pointerup',{pointerType,clientX:110,clientY:108,buttons:0}),false);
  emit(button,'click',{pointerType,buttons:0});
 }
 assert.equal(clicks,3);assert.equal(captures,0);assert.equal(root.scrollTop,0);
 emit(root,'pointerdown');assert.equal(emit(root,'pointermove',{clientY:130}),true);emit(root,'pointerup',{clientY:130,buttons:0});assert.ok(captures>0);
 hook.unmount();root.remove();cleanup();
});
