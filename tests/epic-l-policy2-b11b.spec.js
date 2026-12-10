const {test,expect}=require('@playwright/test');
const AxeBuilder=require('@axe-core/playwright').default;
const path=require('node:path');

const record=(page,name)=>page.getByRole('listitem').filter({has:page.getByRole('heading',{name,exact:true})});
const view=(page,name)=>page.getByRole('navigation').getByRole('button',{name,exact:true}).click();
const identity=async (page,actor)=>{
  await page.getByLabel('Review as').selectOption(actor);
  await page.getByRole('button',{name:'Switch identity'}).click();
  await expect(page.getByRole('status')).toContainText(actor==='visitor'?'You do not have access':'Synthetic identity switched');
};
const screen=async (page,file)=>{
  if (process.env.B11B_SCREENSHOTS==='1') await page.screenshot({path:path.join('docs/qa/evidence/epic-l/b11b',file+'.png'),fullPage:true});
};
async function audit(page) {
  for (const width of [1140,768,390]) {
    await page.setViewportSize({width,height:830});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    expect((await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze()).violations).toEqual([]);
  }
}

test('privacy workflow restores informed independent review, respects scope and synchronizes preservation',async ({page})=>{
  const {startReview}=await import('../scripts/start-epic-l-policy2-b11a.mjs');
  const app=await startReview({evidence:true});
  try {
    await page.goto(app.url);
    const switcher=page.getByRole('button',{name:'Switch identity'});
    await switcher.focus(); await page.keyboard.press('Enter');
    await expect(page.getByRole('status')).toBeFocused();
    await expect(page.getByText('January 1, 2040')).toBeVisible();
    const closed=record(page,'Closed support case');
    await expect(closed).toContainText('Eligible for review');
    await expect(record(page,'Open support case')).toContainText('Automatic open case preservation');
    await expect(record(page,'Serious safety case')).toContainText('Unresolved safety case');
    await closed.getByRole('button',{name:'Place investigation hold'}).click();
    await expect(closed).toContainText('Investigation hold');
    await screen(page,'preservation-desktop');
    const cases=await page.evaluate(()=>fetch('/api/cases').then((response)=>response.json()));
    const closedRef=cases.find(({state})=>state==='CLOSED').reference;
    const openRef=cases.find(({state})=>state==='OPEN').reference;

    await view(page,'Privacy requests');
    await page.getByText('Create a request',{exact:true}).click();
    await page.getByLabel('Synthetic record').selectOption(closedRef);
    await page.getByLabel('Request type').selectOption('export');
    await page.getByRole('button',{name:'Create request'}).click();
    await view(page,'Record preservation');
    await expect(closed).toContainText('Pending privacy request');
    await view(page,'Privacy requests');
    for (const name of ['Verify synthetic identity','Review authorization','Discover records','Evaluate holds'])
      await page.getByRole('button',{name}).click();
    await expect(page.getByRole('heading',{name:'Recorded discovery'})).toBeVisible();
    await expect(page.getByRole('heading',{name:'Recorded preservation assessment'})).toBeVisible();
    await expect(page.getByText('The original reviewer cannot approve this request.',{exact:false})).toBeVisible();
    await screen(page,'privacy-reviewer');

    const manuallyPost=async (endpoint,data)=>page.evaluate(async ([url,body])=>(await fetch('/api/'+url,{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
    })).status,[endpoint,data]);
    expect(await manuallyPost('create',{caseRef:openRef,kind:'access'})).toBe(200);
    await identity(page,'approver');
    await expect(page.getByText('Create a request',{exact:true})).toBeHidden();
    expect(await manuallyPost('create',{caseRef:closedRef,kind:'access'})).toBe(403);
    await identity(page,'approver');
    await page.getByRole('button',{name:/Export request.*Awaiting independent approval/}).click();
    await expect(page.getByRole('heading',{name:'Export request',exact:true})).toBeFocused();
    await expect(page.getByRole('heading',{name:'Recorded discovery'})).toBeVisible();
    await expect(page.getByRole('heading',{name:'Current preservation conditions'})).toBeVisible();
    await screen(page,'independent-approval');
    await page.getByRole('button',{name:'Approve review'}).click();
    await page.getByRole('button',{name:'Check execution eligibility'}).click();
    await identity(page,'scoped');
    await expect(page.getByText('1 pending · 0 awaiting independent approval in this view')).toBeVisible();
    await expect(page.getByRole('button',{name:/Access request/})).toHaveCount(0);
    await expect(page.getByRole('heading',{name:'Recorded discovery'})).toBeVisible();
    await audit(page);
    await screen(page,'privacy-mobile');
    await page.getByRole('button',{name:'Record dry-run outcome'}).click();
    await view(page,'Record preservation');
    await expect(closed).not.toContainText('Pending privacy request');
    await identity(page,'visitor');
    await expect(page.getByRole('navigation')).toBeHidden();
    await expect(page.getByRole('heading',{name:'Recorded discovery'})).toHaveCount(0);
    await expect(page.getByText('1 pending',{exact:false})).toHaveCount(0);
  } finally {await app.close();}
});

test('case evidence stays private in quarantine and admission enables exact original retrieval',async ({page})=>{
  const {startReview}=await import('../scripts/start-epic-l-policy2-b11a.mjs');
  const {samplePng}=await import('../scripts/lib/epic-l-policy2/b11b-fixture.mjs');
  const app=await startReview({evidence:true});
  try {
    await page.goto(app.url); await identity(page,'reviewer'); await view(page,'Case evidence');
    await page.getByLabel('Support case').selectOption({label:'Open support case'});
    const file={name:'synthetic.png',mimeType:'image/png',buffer:samplePng()};
    await page.getByLabel('Sample PNG image').setInputFiles(file);
    await page.getByRole('button',{name:'Reserve and store privately'}).click();
    await expect(page.getByRole('status')).toContainText('Original stored in quarantine');
    await expect(page.getByRole('link',{name:'Download admitted original'})).toHaveCount(0);
    await identity(page,'approver');
    await page.getByLabel('Support case').selectOption({label:'Open support case'});
    await page.getByRole('button',{name:'Record synthetic inspection and admit'}).click();
    await expect(page.getByRole('status')).toContainText('Original admitted');
    await expect(page.getByRole('link',{name:'Download admitted original'})).toHaveCount(0);
    await identity(page,'reviewer');
    await page.getByLabel('Support case').selectOption({label:'Open support case'});
    const link=page.getByRole('link',{name:'Download admitted original'});
    const response=await page.request.get(app.url+await link.getAttribute('href'));
    expect(response.status()).toBe(200);
    expect(await response.body()).toEqual(file.buffer);
    await expect(page.getByText('Preservation: Open case')).toBeVisible();
    await screen(page,'case-evidence');
    await audit(page);
  } finally {await app.close();}
});
