const {test,expect}=require('@playwright/test');
const AxeBuilder=require('@axe-core/playwright').default;
const Path=require('node:path');
const fs=require('node:fs/promises');
const os=require('node:os');

async function identify(page,role) {
  await page.getByLabel('Review as').selectOption(role);
  await page.getByRole('button',{name:'Switch identity'}).click();
  await expect(page.getByRole('status')).toContainText(role==='visitor'?'You do not have access':'Synthetic identity switched');
}
async function screenshot(page,name) {
  if (process.env.B11C_SCREENSHOTS==='1') await page.screenshot({path:Path.join('docs/qa/evidence/epic-l/b11c',name+'.png'),fullPage:true});
}
const job=(page,name)=>page.getByRole('article').filter({has:page.getByRole('heading',{name,exact:true})});

test('archive approval, verified fresh restoration and explicit disposition with accessible scoped workflows',async ({page})=>{
  const {startB11CReview}=await import('../scripts/start-epic-l-policy2-b11c.mjs');
  const parent=await fs.mkdtemp(Path.join(os.tmpdir(),'b11c-browser-'));
  let app;
  try {
    app=await startB11CReview({directory:Path.join(parent,'workspace')});
    await page.goto(app.url);
    await identify(page,'reviewer');
    const navigation=page.getByRole('navigation');
    await navigation.getByRole('button',{name:'Exports and recovery'}).focus();
    await page.keyboard.press('Enter');
    const purpose=page.getByLabel('Review purpose');
    await purpose.selectOption('portability');
    await page.getByRole('button',{name:'Preview export scope'}).click();
    await expect(page.getByRole('heading',{name:'Disclosure scope'})).toBeVisible();
    await expect(page.getByText('Private contact records · 1')).toBeVisible();
    await screenshot(page,'privacy-export');
    await purpose.selectOption('backup');
    await page.getByRole('button',{name:'Request independent approval'}).click();
    await expect(page.getByRole('status')).toContainText('Request saved');
    await expect(page.getByRole('button',{name:'Approve archive request'})).toHaveCount(0);
    await identify(page,'approver');
    const backup=job(page,'Disaster recovery backup');
    await backup.getByRole('button',{name:'Review disclosure and dependencies'}).click();
    await expect(backup.getByText(/2 evidence dependencies/)).toBeVisible();
    await screenshot(page,'archive-approval');
    await backup.getByRole('button',{name:'Approve archive request'}).click();
    await identify(page,'reviewer');
    await backup.getByRole('button',{name:'Create encrypted archive'}).click();
    await expect(backup.getByRole('paragraph').filter({hasText:'Encrypted archive saved'})).toBeVisible();
    await backup.getByRole('button',{name:'Request isolated restoration'}).click();
    await expect(job(page,'Isolated restoration')).toContainText('Awaiting independent approval');
    await identify(page,'approver');
    await job(page,'Isolated restoration').getByRole('button',{name:'Approve isolated restore'}).click();
    await identify(page,'reviewer');
    await purpose.selectOption('disposition');
    await page.getByLabel('Authorized scope').selectOption({label:'Disposable closed-case evidence'});
    await page.getByRole('button',{name:'Request independent approval'}).click();
    await expect(job(page,'Synthetic evidence disposition')).toContainText('Awaiting independent approval');
    await identify(page,'approver');
    await job(page,'Synthetic evidence disposition').getByRole('button',{name:'Approve synthetic disposition'}).click();
    await identify(page,'reviewer');
    const disposition=job(page,'Synthetic evidence disposition');
    await screenshot(page,'disposition-confirmation');
    await disposition.getByRole('checkbox',{name:/Confirm irreversible removal/}).check();
    await disposition.getByRole('button',{name:'Remove synthetic original'}).click();
    await expect(disposition).toContainText('Synthetic disposition completed');
    const restore=job(page,'Isolated restoration');
    await restore.getByRole('button',{name:'Restore to a fresh isolated workspace'}).click();
    await expect(restore).toContainText('Candidate awaits independent validation',{timeout:45000});
    await expect(restore).toContainText('1 dispositions');
    await identify(page,'approver');
    await restore.getByRole('button',{name:'Record verified recovery candidate'}).click();
    await expect(page.getByRole('status')).toContainText('Independent recovery validation recorded',{timeout:45000});
    await expect(restore).toContainText('Verified isolated recovery candidate');
    await screenshot(page,'verified-restoration');
    for (const width of [1140,768,390]) {
      await page.setViewportSize({width,height:850});
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
      expect((await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze()).violations).toEqual([]);
    }
    await screenshot(page,'recovery-mobile');
    await identify(page,'visitor');
    await expect(page.getByText('Verified isolated recovery candidate')).toHaveCount(0);
  } finally {
    if (app) await app.close();
    await fs.rm(parent,{recursive:true,force:true});
  }
});
