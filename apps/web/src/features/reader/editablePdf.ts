import {getDocument, type PDFDocumentProxy} from 'pdfjs-dist';

type Sheet = {pdf: PDFDocumentProxy; page: number; id: string};
type View = {sheets: Sheet[]; blanks: ReturnType<typeof getDocument>[]};
const views = new WeakMap<PDFDocumentProxy, View>();

export function editablePdf(original: PDFDocumentProxy): PDFDocumentProxy {
  const state: View = {sheets:Array.from({length:original.numPages},(_,index)=>({pdf:original,page:index+1,id:crypto.randomUUID()})),blanks:[]};
  const proxy = new Proxy(original, {get(target, key) {
    if (key === 'numPages') return state.sheets.length;
    if (key === 'getPage') return (number: number) => {
      const sheet=state.sheets[number-1];
      if (!sheet) return Promise.reject(Error('页面不存在'));
      return sheet.pdf.getPage(sheet.page);
    };
    const value=Reflect.get(target,key,target);
    return typeof value === 'function' ? value.bind(target) : value;
  }});
  views.set(proxy,state);
  return proxy;
}

export function pageIdentity(pdf: PDFDocumentProxy, page: number): string {
  return views.get(pdf)?.sheets[page-1]?.id || String(page);
}

function blankPdf(width: number, height: number) {
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << >> >>`];
  let text='%PDF-1.4\n';
  const offsets=[0];
  objects.forEach((object,index)=>{offsets.push(text.length);text+=`${index+1} 0 obj\n${object}\nendobj\n`;});
  const xref=text.length;
  text+='xref\n0 4\n0000000000 65535 f \n'+offsets.slice(1).map(offset=>String(offset).padStart(10,'0')+' 00000 n \n').join('');
  text+=`trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(text);
}

export async function preparePageLayout(pdf: PDFDocumentProxy, pages: (number | null)[]) {
  const state=views.get(pdf)!;
  let blank: PDFDocumentProxy | undefined;
  let task: ReturnType<typeof getDocument> | undefined;
  if (pages.includes(null)) {
    const viewport=(await pdf.getPage(1)).getViewport({scale:1});
    task=getDocument({data:blankPdf(viewport.width,viewport.height)});
    blank=await task.promise;
  }
  const sheets=pages.map(page=>page===null ? {pdf:blank!,page:1,id:crypto.randomUUID()} : state.sheets[page-1]);
  return {
    apply() {state.sheets=sheets;if(task)state.blanks.push(task);},
    cancel() {if(task)void task.destroy();},
  };
}

export function disposeEditablePdf(pdf: PDFDocumentProxy) {
  for (const blank of views.get(pdf)?.blanks || []) void blank.destroy();
  views.delete(pdf);
}
