import {test,expect} from '@playwright/test';
test('strong palm protection removes native scrollbar hit areas and restores normal scrolling',async({page})=>{
 await page.goto('/');
 const result=await page.evaluate(async()=>{
  const {installWritingProtection}=await import('/src/features/reader/writingProtection.ts');
  const style=document.createElement('link');style.rel='stylesheet';style.href='/src/pdf-reader.css';document.head.append(style);await new Promise(resolve=>{style.onload=resolve;});
  const box=document.createElement('div');box.style.cssText='position:fixed;left:50px;top:80px;width:400px;height:300px;overflow-y:scroll;z-index:9999;background:white';box.innerHTML='<div style="height:1400px">test</div>';document.body.append(box);
  let clock=0;const release=installWritingProtection(window,document,()=>clock);
  const scrollbar=getComputedStyle(box,'::-webkit-scrollbar').width;
  const overflow=getComputedStyle(document.documentElement).overflow;
  const emit=(type,init)=>{const e=new PointerEvent(type,{bubbles:true,cancelable:true,clientX:150,clientY:200,...init});box.dispatchEvent(e);return e.defaultPrevented;};
  const edge=emit('pointerdown',{pointerType:'touch',pointerId:9,clientX:445,width:1,height:1});
  emit('pointerdown',{pointerType:'pen',pointerId:10,buttons:1,pressure:.5});
  const palm=emit('pointerdown',{pointerType:'touch',pointerId:11});
  emit('pointerup',{pointerType:'pen',pointerId:10,buttons:0,pressure:0});clock=400;
  const cooldown=emit('pointerdown',{pointerType:'touch',pointerId:12});clock=1000;
  const finger=emit('pointerdown',{pointerType:'touch',pointerId:13,width:1,height:1});
  const mouse=emit('pointerdown',{pointerType:'mouse',pointerId:14,buttons:1});
  release();const restored=getComputedStyle(box,'::-webkit-scrollbar').width;
  box.remove();style.remove();return {scrollbar,overflow,edge,palm,cooldown,finger,mouse,restored};
 });
 expect(result).toMatchObject({scrollbar:'0px',overflow:'hidden',edge:true,palm:true,cooldown:true,finger:false,mouse:false});expect(result.restored).not.toBe('0px');
});
