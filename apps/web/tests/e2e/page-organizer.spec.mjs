import {test, expect} from '@playwright/test';

test('page organizer moves originals, inserts a blank and exposes manual outline editing', async ({page}) => {
  await page.goto('/');
  await page.locator('.library-book').filter({hasText:'E2E Native'}).getByRole('button',{name:/打开教材/}).click();
  await page.getByRole('button',{name:/继续 PDF/}).click();
  await expect(page.locator('.continuous-page canvas').first()).toBeVisible();
  await page.getByTitle('页面缩略图',{exact:true}).click();
  await page.getByRole('button',{name:'手动编辑目录',exact:true}).click();
  await expect(page.locator('.outline-editor')).toBeVisible();
  await page.locator('.outline-editor').getByRole('button',{name:'关闭',exact:true}).click();
  await page.getByRole('button',{name:'编辑页序 / 插入空白页',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'编辑页面顺序'});
  await dialog.getByRole('button',{name:'开始编辑',exact:true}).click();
  const first=dialog.getByRole('button',{name:'拖动第 1 页',exact:true});
  const second=dialog.getByRole('button',{name:'拖动第 2 页',exact:true});
  const a=await first.boundingBox(),b=await second.boundingBox();
  await page.mouse.move(a.x+a.width/2,a.y+a.height/2);
  await page.mouse.down();
  await page.mouse.move(b.x+b.width/2,b.y+b.height/2,{steps:4});
  await page.mouse.up();
  await expect(dialog.locator('article').first()).toHaveAttribute('data-sheet-id','2');
  await dialog.getByRole('button',{name:'在所选页后插入空白页',exact:true}).click();
  await expect(dialog.locator('article')).toHaveCount(3);
  const saved=page.waitForResponse(r=>r.url().endsWith('/pages')&&r.request().method()==='PUT');
  await dialog.getByRole('button',{name:'保存页序',exact:true}).click();
  expect((await saved).status()).toBe(200);
  await expect(dialog).toBeHidden();
});
