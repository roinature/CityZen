// Isolated browser context; all generated city state is disposable test data.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const errors = []; page.on('pageerror', e => errors.push(e.message));
await page.route('**/src/main.ts*', route => route.fulfill({ contentType: 'text/javascript', body: `
  const [{ StreetAtelier }, { StreetFurniture }, { CITY_STYLES }, roads, shared, { GameMenu }, { ModelGallery }] = await Promise.all([
    import('/src/ui/StreetAtelier.ts'), import('/src/world/StreetFurniture.ts'), import('/src/world/CityStyle.ts'), import('/src/world/RoadSurface.ts'),
    import('/@fs/Users/roibenhaim/Documents/GitHub/CityZen/shared/src/index.ts'), import('/src/ui/GameMenu.ts'), import('/src/ui/ModelGallery.ts')
  ]);
  const q = window.qa = { ...shared, ...roads, CITY_STYLES, StreetFurniture, ModelGallery };
  q.room = new shared.CityRoom('atelier-test', 'Cedar Bay', 'owner', 'Mayor');
  const lot = (x,z) => ({ id:x+','+z, type:'road_street', position:{x,z}, placedBy:'qa', placedAt:0 });
  q.room.state.buildings = Array.from({length:22},(_,i)=>lot(i+4,12)).concat(Array.from({length:20},(_,i)=>lot(14,i+3)).filter(b=>b.position.z!==12));
  q.furniture = new StreetFurniture(false);
  q.failSave = false; q.applied = 0; q.saveCalls = 0; q.saveDelay = 0;
  q.atelier = new StreetAtelier(document.body, async naming => {
    q.saveCalls++;
    if (q.saveDelay) await new Promise(resolve=>setTimeout(resolve,q.saveDelay));
    if (q.failSave) return {success:false,error:'Connection interrupted. Your draft is safe.'};
    const result=q.room.setStreetNames(naming); q.applied++;
    if(result.success) q.furniture.rebuild(q.room.state.buildings,q.indexRoads(q.room.state.buildings),64,q.CITY_STYLES.classic,false,()=>false,naming);
    return result;
  });
  q.menu = new GameMenu(document.body, {onSave(){},onLoadCity(){},onRestart(){},onEndGame(){},onOptions(){},onPlanTown(){},onResume(){},fetchCities:async()=>[],onStreetNames:()=>q.atelier.show(q.room.state)});
  q.menu.show();
` }));
const output = process.env.QA_OUTPUT || '/tmp/cityzen-street-atelier-qa'; await fs.mkdir(output, { recursive: true });
try {
  await page.goto(process.env.QA_URL || 'http://127.0.0.1:5173'); await page.waitForFunction(() => window.qa?.menu);
  await page.getByRole('button', {name:'Street Atelier', exact:true}).click();
  const dialog = page.getByRole('dialog', {name:'Street Atelier',exact:true}); await dialog.waitFor();
  assert.equal(await dialog.locator('.atelier-row').count(),2,'Only actual connected street runs are listed');
  await dialog.getByRole('button',{name:/Coastal light/}).click();
  const input = dialog.locator('input').first(); await input.fill('Harbor & Pine');
  await dialog.getByRole('button',{name:'Pin street 1',exact:true}).click();
  const secondBefore=await dialog.locator('input').nth(1).inputValue();
  await dialog.getByRole('button',{name:/Reshuffle/}).click();
  assert.equal(await input.inputValue(),'Harbor & Pine','Pinned names survive reshuffling');
  assert.notEqual(await dialog.locator('input').nth(1).inputValue(),secondBefore,'Unpinned names refresh');
  assert.equal(await page.evaluate(()=>window.qa.room.state.streetNaming),undefined,'Generator is a draft');
  await page.screenshot({path:`${output}/desktop.png`});
  await input.fill(''); await dialog.getByRole('button',{name:'Apply names to city'}).click();
  assert.match(await dialog.locator('[role=status]').innerText(),/1–32/);
  await input.fill('Harbor & Pine'); await page.evaluate(()=>{window.qa.failSave=true;window.qa.saveDelay=150;});
  const beforeFailure=await dialog.boundingBox();
  const saveCallsBefore=await page.evaluate(()=>window.qa.saveCalls);
  await dialog.getByRole('button',{name:'Apply names to city'}).click();
  await page.evaluate(()=>{void window.qa.atelier.apply();});
  await page.waitForFunction(()=>!window.qa.atelier.busy);
  assert.equal(await page.evaluate(()=>window.qa.saveCalls),saveCallsBefore+1,'Repeated save attempts submit once');
  assert.deepEqual(await dialog.boundingBox(),beforeFailure,'Save errors do not resize or reposition the dialog');
  assert.equal(await dialog.isVisible(),true); assert.equal(await input.inputValue(),'Harbor & Pine');
  assert.match(await dialog.locator('[role=status]').innerText(),/draft is safe/);
  await page.evaluate(()=>window.qa.failSave=false); await dialog.getByRole('button',{name:'Apply names to city'}).click();
  await page.waitForFunction(()=>!window.qa.atelier.isVisible() && !window.qa.furniture.signs.loading);
  const live=await page.evaluate(()=>{
    const q=window.qa,s=q.furniture.signs;
    return {naming:q.room.state.streetNaming,placements:s.placements,labels:s.group.children.filter(m=>m.name==='street-sign-live-labels').map(m=>({vertices:m.geometry.attributes.position.count,texture:[m.material.map.image.width,m.material.map.image.height]})),baseBatches:s.group.children.filter(m=>m.isInstancedMesh).length};
  });
  assert.equal(live.baseBatches,4); assert.equal(live.labels.length,1,'Live sign text uses one atlas draw');
  assert.ok(live.placements.some(p=>p.upperName==='Harbor & Pine'||p.lowerName==='Harbor & Pine'),'Signs use the saved name');
  assert.ok(Object.values(live.naming.names).includes('Harbor & Pine'));
  // Reopening resolves the saved names; cancelling further edits leaves the city untouched.
  await page.evaluate(()=>window.qa.atelier.show(window.qa.room.state));
  assert.equal(await input.inputValue(),'Harbor & Pine'); await input.fill('Discard me');
  await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
  assert.ok(await page.evaluate(()=>Object.values(window.qa.room.state.streetNaming.names).includes('Harbor & Pine')));
  await page.evaluate(()=>window.qa.atelier.show(window.qa.room.state));
  await page.setViewportSize({width:390,height:844}); await page.screenshot({path:`${output}/mobile.png`});
  assert.equal(await page.evaluate(()=>{const d=document.querySelector('.street-atelier');return d.scrollWidth<=d.clientWidth+1;}),true,'No mobile horizontal overflow');
  await dialog.getByRole('button',{name:'Apply names to city'}).scrollIntoViewIfNeeded();
  const mobileApply=await dialog.getByRole('button',{name:'Apply names to city'}).boundingBox();
  assert.ok(mobileApply.y>=0 && mobileApply.y+mobileApply.height<=844,'Mobile save action remains onscreen');
  await page.keyboard.press('Escape'); assert.equal(await dialog.isVisible(),false,'Escape closes the modal');
  // Stress editing uses stable fields and paints no map geometry for text-only edits.
  await page.setViewportSize({width:1440,height:1000});
  await page.evaluate(()=>{
    const q=window.qa;
    q.room.state.buildings=Array.from({length:64},(_,z)=>Array.from({length:64},(_,x)=>({id:`${x},${z}`,type:'road_street',position:{x,z},placedBy:'qa',placedAt:0}))).flat();
    q.atelier.show(q.room.state);
  });
  await page.waitForTimeout(100);
  assert.equal(await dialog.locator('.atelier-row').count(),128);
  const stability=await page.evaluate(async()=>{
    const q=window.qa,a=q.atelier,list=document.querySelector('.atelier-streets');
    const field=list.querySelector('input'); field.focus();
    await new Promise(requestAnimationFrame);
    let paints=0;const draw=a.draw.bind(a);a.draw=()=>{paints++;draw();};
    const start=performance.now();
    for(let i=0;i<100;i++){field.value='A name '+i;field.dispatchEvent(new Event('input',{bubbles:true}));}
    const editMs=performance.now()-start;
    await new Promise(requestAnimationFrame);
    const box=field.getBoundingClientRect();document.querySelector('[data-pin]').click();
    const pinnedBox=field.getBoundingClientRect();
    list.scrollTop=400;const scroll=list.scrollTop;
    document.querySelector('[data-action=shuffle]').click();
    const same=field===list.querySelector('input'),focused=document.activeElement===field;
    return {paints,editMs,same,focused,scrollStable:list.scrollTop===scroll,pinStable:box.x===pinnedBox.x&&box.width===pinnedBox.width};
  });
  assert.equal(stability.paints,0,'Typing and reshuffling never redraw map geometry');
  assert.ok(stability.same&&stability.focused&&stability.scrollStable&&stability.pinStable,'Editing preserves field identity, focus, list scroll, and pin width');
  assert.ok(stability.editMs<500,'100 text updates avoid a long UI stall');
  await page.screenshot({path:`${output}/large-city.png`});
  await page.setViewportSize({width:900,height:520});
  await dialog.getByRole('button',{name:/Reshuffle/}).click();
  assert.ok(await dialog.getByRole('button',{name:'Apply names to city'}).isVisible(),'Save stays available on short screens');
  await page.evaluate(()=>window.qa.atelier.hide());
  // Gallery uses the same runtime labels, and releases the atlas on close.
  await page.setViewportSize({width:1440,height:1000});
  await page.evaluate(()=>{
    const q=window.qa; q.gallery=new q.ModelGallery(document.body,()=>{},()=>['Harbor & Pine','Lighthouse Avenue']);
    q.gallery.selected=q.gallery.models.find(m=>m.id==='street-sign/street-sign');q.gallery.show();
  });
  await page.waitForFunction(()=>window.qa.gallery.model||document.querySelector('.gallery-error'));
  assert.equal(await page.locator('.gallery-error').count(),0);
  const atlas=await page.evaluate(()=>{
    const q=window.qa; const labels=q.gallery.model.getObjectByName('street-sign-live-labels');
    q.disposed={geometry:0,material:0,texture:0};
    labels.geometry.addEventListener('dispose',()=>q.disposed.geometry++);labels.material.addEventListener('dispose',()=>q.disposed.material++);labels.material.map.addEventListener('dispose',()=>q.disposed.texture++);
    q.gallery.update(0);return !!labels;
  }); assert.ok(atlas);
  await page.screenshot({path:`${output}/live-sign.png`});
  await page.evaluate(()=>window.qa.gallery.hide());
  assert.deepEqual(await page.evaluate(()=>window.qa.disposed),{geometry:1,material:1,texture:1});
  // Instance rebuilds release previous label geometry, material and texture.
  const cleanup=await page.evaluate(()=>{
    const q=window.qa,labels=q.furniture.signs.group.getObjectByName('street-sign-live-labels');let disposed=0;
    for(const resource of [labels.geometry,labels.material,labels.material.map])resource.addEventListener('dispose',()=>disposed++);
    q.furniture.clear();return disposed;
  }); assert.equal(cleanup,3);
  assert.deepEqual(errors,[]);
  const result={draftAndPinning:true,saveFailureRecovery:true,savedNames:true,cancel:true,mobile:true,runtimeAtlas:true,cleanup:true,stability,errors};
  await fs.writeFile(`${output}/results.json`,JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
} finally {await browser.close();}
