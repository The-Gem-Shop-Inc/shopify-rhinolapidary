import assert from 'node:assert/strict';
import test from 'node:test';
import {acceptCustomerJourney} from './lib/epic-l-policy2/f6-acceptance.mjs';
import {renderStorefront} from './lib/epic-l-policy2/storefront.mjs';
import {mountStorefront,checkAssets} from './lib/epic-l-policy2/storefront-browser.mjs';
import proposal from '../data/epic-l-policy2-storefront-proposal.json' with {type:'json'};
import journey from '../data/epic-l-policy2-b11f1-journey.json' with {type:'json'};

test('inactive hosts, mismatched template and governed destinations',async()=>{
  assert.equal(proposal.active,false);
  assert.equal(proposal.retain,journey.fallback.path);
  assert.deepEqual(proposal.routes.map(r=>r.path),journey.routes.map(r=>'/pages/'+r.handle));
  for(const {path,kind} of proposal.routes){
    for(const opts of [{host:'rhinolapidary.com'},{host:'preview.myshopify.com'},{host:'customer.local.invalid'},
      ...(kind==='hub'?[]:[{handle:'support'}])]){
      const html=await renderStorefront(path,opts);
      const main=html.match(/<main\b[\s\S]*?<\/main>/)[0];
      assert.match(main,/href="\/pages\/contact"/);
      assert.doesNotMatch(main,/<form\b|data-customer-|rhino-customer-.*\.js|href="\/pages\/(?!contact)|synthetic@/);
      assert.doesNotMatch(html.replace(main,''),/href="\/pages\/(?:machine-registration|support-request|warranty-inquiry|request-status|support)"/);
    }
  }
});

async function checkFallback(page,origin){
  const catalog=origin+'/v1/catalog';
  await page.route(catalog,route=>route.fulfill({status:503,body:''}),{times:1});
  await page.goto(origin+'/pages/machine-registration');
  const retry=page.locator('[data-catalog-retry]');
  await retry.waitFor({state:'visible'});
  assert.ok(await page.locator('[data-review]').isDisabled());
  assert.ok(await page.locator('main a[href="/pages/contact"]').isVisible());
  await retry.press('Enter');
  await page.locator('[name=machineKey] option:nth-child(2)').waitFor({state:'attached'});
  assert.ok(await page.locator('[data-review]').isEnabled());

  await page.setViewportSize({width:390,height:900});
  await page.locator('#Details-menu-drawer-container > summary').press('Enter');
  const contact=page.locator('header-drawer a[href="/pages/contact"]');
  await contact.waitFor({state:'visible'});
  await contact.press('Enter');
  await page.locator('#ContactForm').waitFor();
  assert.equal(new URL(page.url()).pathname,proposal.retain);
  await page.setViewportSize({width:1140,height:900});
}

async function correctRegistration(page){
  const key=key=>page.keyboard.press(key);
  assert.equal(await page.evaluate(()=>document.activeElement.id),'RegistrationReview');
  await key('Tab');
  assert.ok(await page.locator('[data-edit]:focus').count());
  await key('Enter');
  assert.ok(await page.locator('[data-review]:focus').count());
  await page.locator('[name=firstUseState]').nth(1).selectOption('NOT_STARTED');
  await page.locator('[data-review]').press('Enter');
  assert.match(await page.locator('[data-review-list]').innerText(),/Not used yet/);
}

test('Trade page and section rendering through F6 acceptance',{timeout:360000},async t=>{
  const assets={};
  async function checkState(page,state,width,errors){
    assert.deepEqual(errors,[]);
    assert.equal(new URL(page.url()).search,'');
    assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
    if(state==='recovered status')assert.ok(await page.locator('#StatusResultHeading:focus').count());
    if(state==='recovery challenge')assert.ok(await page.locator('#StatusCode:focus').count());
    const path=new URL(page.url()).pathname;
    if(!assets[path])assets[path]=await checkAssets(page);
    assert.equal(await page.locator('main h1').count(),1);
    assert.equal(await page.locator('main input[type=file]').count(),0);
    assert.equal(await page.locator('header a[href="/pages/contact"]:visible').count(),width>=990?1:0);
    if(state==='hub' && width===1140){
      await page.keyboard.press('Tab');
      assert.ok(await page.locator('.skip-to-content-link:focus').count());
      await page.keyboard.press('Enter');
      assert.ok(await page.locator('#MainContent:focus').count());
    }
  }
  await acceptCustomerJourney(t,{mountStorefront,checkState,correctRegistration,checkFallback});
  console.log('SF05_ASSETS',assets);
});
