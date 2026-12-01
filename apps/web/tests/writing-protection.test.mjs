import {test,afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const dom=new JSDOM('<html><body><div id="scroll"><div id="target">canvas</div><button id="control"><span>action</span></button></div></body></html>',{url:'http://localhost/'});
globalThis.window=dom.window;globalThis.document=dom.window.document;globalThis.localStorage=dom.window.localStorage;
class Pointer extends dom.window.MouseEvent {constructor(type,init={}){super(type,{bubbles:true,cancelable:true,...init});for(const key of ['pointerId','pointerType','pressure','width','height'])Object.defineProperty(this,key,{value:init[key]??(key==='pointerId'?1:key==='pointerType'?'touch':1)});}}
globalThis.PointerEvent=Pointer;
const {installWritingProtection,readPalmProtection,PALM_SETTING}=await import('../.tmp/tests/features/reader/writingProtection.js');
let release;afterEach(()=>{release?.();release=undefined;localStorage.clear();});
const target=document.querySelector('#target');
const emit=(type,init={},node=target)=>{const event=new Pointer(type,{clientX:200,clientY:200,...init});node.dispatchEvent(event);return event.defaultPrevented;};
function setup(){let clock=0;release=installWritingProtection(window,document,()=>clock);return value=>{clock=value;};}
const pen={pointerType:'pen',pointerId:80,buttons:1,pressure:.5};
test('pen contact, lift cooldown and a latched palm block window-wide touch; mouse and pen remain usable',()=>{
 const time=setup();assert.equal(emit('pointerdown',pen),false);assert.equal(emit('pointerdown',{pointerId:2}),true);emit('pointerup',{...pen,buttons:0,pressure:0});
 time(400);assert.equal(emit('pointerdown',{pointerId:3}),true);time(1000);assert.equal(emit('pointermove',{pointerId:3}),true);assert.equal(emit('pointerup',{pointerId:3}),true);
 assert.equal(emit('pointerdown',{pointerId:3}),false);assert.equal(emit('pointerdown',{pointerType:'mouse',pointerId:4,buttons:1}),false);
 assert.equal(emit('pointerdown',pen),false);
});
test('right edge is rejected before pen contact; large center fingers and hover remain allowed',()=>{
 setup();assert.equal(emit('pointermove',{...pen,buttons:0,pressure:0}),false);
 assert.equal(emit('pointerdown',{pointerId:1}),false);
 assert.equal(emit('pointerdown',{pointerId:2,clientX:window.innerWidth-10}),true);
 assert.equal(emit('pointerdown',{pointerId:3,width:44,height:50}),false);
 assert.equal(emit('click',{pointerId:3,width:44,height:50}),false);
});
test('internal scrollbar edge is protected and existing pan is cancelled when pen lands',()=>{
 setup();const scroll=document.querySelector('#scroll');scroll.style.overflowY='auto';Object.defineProperty(scroll,'scrollHeight',{value:1000,configurable:true});Object.defineProperty(scroll,'clientHeight',{value:500,configurable:true});scroll.getBoundingClientRect=()=>({left:100,right:600,top:0,bottom:500});
 assert.equal(emit('pointerdown',{pointerId:8,clientX:590}),true);
 let cancelled=0;target.addEventListener('pointercancel',()=>{cancelled++;},{once:true});emit('pointerdown',{pointerId:9});emit('pointerdown',pen);
 assert.ok(cancelled>=1);assert.equal(emit('pointermove',{pointerId:9}),true);
});
test('ending protection restores root and detaches interception; preference defaults on and can be disabled',()=>{
 setup();assert.equal(document.documentElement.dataset.writingProtected,'true');release();release=undefined;assert.equal(document.documentElement.dataset.writingProtected,undefined);assert.equal(emit('pointerdown',{clientX:window.innerWidth-1}),false);
 assert.equal(readPalmProtection(),true);localStorage.setItem(PALM_SETTING,'false');assert.equal(readPalmProtection(),false);
});

test('buttons at the right edge respond immediately after pen lift and stylus clicks bypass touch capability hints',()=>{
 const clock=setup(),control=document.querySelector('#control span');
 emit('pointerdown',pen);emit('pointerup',{...pen,buttons:0,pressure:0});clock(100);
 const finger={pointerId:44,clientX:window.innerWidth-8};
 assert.equal(emit('pointerdown',finger,control),false);assert.equal(emit('pointerup',finger,control),false);assert.equal(emit('click',finger,control),false);
 const stylus=new Pointer('click',{...pen,clientX:window.innerWidth-8});Object.defineProperty(stylus,'sourceCapabilities',{value:{firesTouchEvents:true}});control.dispatchEvent(stylus);assert.equal(stylus.defaultPrevented,false);
 assert.equal(emit('pointerdown',{pointerId:45}),true);
});
test('a rejected palm cannot click but a subsequent intended tap at the same coordinates is accepted',()=>{
 setup();const control=document.querySelector('#control');emit('pointerdown',pen);
 assert.equal(emit('pointerdown',{pointerId:55},control),true);assert.equal(emit('pointerup',{pointerId:55},control),true);assert.equal(emit('click',{pointerId:55},control),true);
 emit('pointerup',{...pen,buttons:0,pressure:0});
 assert.equal(emit('pointerdown',{pointerId:56},control),false);assert.equal(emit('pointerup',{pointerId:56},control),false);
 const legacy=new dom.window.MouseEvent('click',{bubbles:true,cancelable:true,clientX:200,clientY:200});Object.defineProperty(legacy,'sourceCapabilities',{value:{firesTouchEvents:true}});control.dispatchEvent(legacy);assert.equal(legacy.defaultPrevented,false);
});
