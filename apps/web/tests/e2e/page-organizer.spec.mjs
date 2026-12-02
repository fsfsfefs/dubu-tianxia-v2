import {test, expect} from '@playwright/test';

test('thumbnail long press saves order and one-click blank insertion keeps the reader open', async ({page}, info) => {
  const title=info.project.name==='touch'?'E2E Bookmarks':'E2E Native';
  await page.goto('/');
  const documents=(await(await page.request.get('/api/documents')).json()).documents;
  const book=documents.find(item=>item.title===title);
  await page.locator('.library-book').filter({hasText:title}).getByRole('button',{name:/打开教材/}).click();
  await page.getByRole('button',{name:/继续 PDF/}).click();
  await expect(page.locator('.continuous-page canvas').first()).toBeVisible();
  await page.getByTitle('页面缩略图',{exact:true}).click();
  const sidebar=page.locator('.reader-side-panel').filter({has:page.getByRole('button',{name:'插入空白页',exact:true})});
  await sidebar.getByRole('button',{name:'手动编辑目录',exact:true}).click();
  await expect(page.locator('.outline-editor')).toBeVisible();
  await page.locator('.outline-editor').getByRole('button',{name:'关闭',exact:true}).click();
  const first=sidebar.locator('[data-page-sort="1"] .thumbnail-jump');
  const second=sidebar.locator('[data-page-sort="2"] .thumbnail-jump');
  const a=await first.boundingBox(),b=await second.boundingBox();
  const saved=page.waitForResponse(r=>r.url().endsWith('/pages')&&r.request().method()==='PUT');
  const x=a.x+a.width/2,y=a.y+a.height/2,ty=b.y+b.height*.65;
  if(info.project.name==='touch'){
    const cdp=await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});
    await page.waitForTimeout(550);
    await expect(sidebar.locator('[data-dragging=true]')).toHaveCount(1);
    await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:ty,id:1}]});
    await expect(sidebar.locator('.page-sort-item').first()).toHaveAttribute('data-page-sort','2');
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await cdp.detach();
  }else{
    await page.mouse.move(x,y);await page.mouse.down();await page.waitForTimeout(550);
    await expect(sidebar.locator('[data-dragging=true]')).toHaveCount(1);
    await page.mouse.move(x,ty,{steps:4});
    await expect(sidebar.locator('.page-sort-item').first()).toHaveAttribute('data-page-sort','2');
    await page.mouse.up();
  }
  expect((await saved).status()).toBe(200);
  await expect(sidebar.locator('[data-page-sort="2"] .thumbnail-item')).toHaveAttribute('aria-current','page');
  await expect(page.getByLabel('PDF页码',{exact:true})).toHaveValue('2');
  await expect(sidebar.getByRole('button',{name:'插入空白页',exact:true})).toBeEnabled();
  await page.evaluate(()=>{window.__keptReader=document.querySelector('.pdf-reader');window.__keptCanvas=document.querySelector('[data-page-number="2"] canvas');window.__keptScroll=document.querySelector('.pdf-scroll').scrollTop;});
  const inserted=page.waitForResponse(r=>r.url().endsWith('/pages')&&r.request().method()==='PUT');
  await sidebar.getByRole('button',{name:'插入空白页',exact:true}).click();
  const response=await inserted;
  expect(response.status()).toBe(200);
  expect(response.request().postDataJSON().pages).toEqual([1,2,null]);
  await expect(page.getByLabel('PDF页码',{exact:true})).toHaveValue('2');
  expect(await page.evaluate(()=>document.querySelector('.pdf-reader')===window.__keptReader && document.querySelector('[data-page-number="2"] canvas')===window.__keptCanvas)).toBe(true);
  expect(await page.evaluate(()=>Math.abs(document.querySelector('.pdf-scroll').scrollTop-window.__keptScroll))).toBeLessThan(2);
  await expect(sidebar.locator('.thumbnail-item')).toHaveCount(3);
  expect((await(await page.request.get(`/api/documents/${book.id}/pages`)).json()).page_count).toBe(3);
  const deleted=page.waitForResponse(r=>r.url().endsWith('/pages')&&r.request().method()==='PUT');
  await sidebar.getByRole('button',{name:'删除当前页',exact:true}).click();
  const deletion=await deleted;
  expect(deletion.status()).toBe(200);
  expect(deletion.request().postDataJSON().pages).toEqual([1,3]);
  await expect(sidebar.locator('.thumbnail-item')).toHaveCount(2);
  await expect(page.getByLabel('PDF页码',{exact:true})).toHaveValue('2');
  expect(await page.evaluate(()=>document.querySelector('.pdf-reader')===window.__keptReader)).toBe(true);
  await sidebar.getByRole('button',{name:'删除当前页',exact:true}).click();
  await expect(sidebar.locator('.thumbnail-item')).toHaveCount(1);
  await expect(sidebar.getByRole('button',{name:'删除当前页',exact:true})).toBeDisabled();

});
