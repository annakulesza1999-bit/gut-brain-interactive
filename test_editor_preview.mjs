import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir,readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href);
const url='http://127.0.0.1:8765/editor-preview.html',out='preview-test-output';
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function enabled(locator){for(let i=0;i<120;i++){if(await locator.isEnabled().catch(()=>false))return;await delay(250);}throw Error('Control never enabled: '+locator);}
test('actual local editor: no network session, save/reload, media, backup, import, anatomy', {timeout:180000}, async t=>{
 await mkdir(out,{recursive:true});
 const server=spawn('python3',['dist-preview/open-preview.py'],{env:{...process.env,GM_NO_BROWSER:'1'},stdio:['ignore','pipe','pipe']});
 t.after(()=>server.kill());let log='';server.stderr.on('data',d=>log+=d);
 let ready=false;for(let i=0;i<60;i++){try{if((await fetch(url)).ok){ready=true;break;}}catch{}await delay(100);}
 assert.ok(ready,log);
 assert.equal((await fetch(new URL('/api/info',url))).status,404);
 assert.equal((await fetch(new URL('/socket.io/',url))).status,404);
 const browser=await chromium.launch({headless:true,args:['--enable-webgl','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 t.after(()=>browser.close());
 const context=await browser.newContext({viewport:{width:1366,height:900},acceptDownloads:true});
 const page=await context.newPage(),errors=[],external=[],sessionRequests=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('request',req=>{const u=new URL(req.url());if(u.origin!==new URL(url).origin&&!['data:','blob:'].includes(u.protocol))external.push(req.url());if(u.pathname.startsWith('/socket.io')||u.pathname.startsWith('/api/'))sessionRequests.push(req.url());});
 try{
  await page.goto(url);await page.getByRole('heading',{name:'My presentations'}).waitFor();
  await enabled(page.getByRole('button',{name:'Open a practice presentation'}));await page.screenshot({path:out+'/01-library.png'});
  await page.getByRole('button',{name:'Open a practice presentation'}).click();
  const prompt=page.getByPlaceholder('Type your question or prompt here...');
  await prompt.waitFor();await prompt.fill('Preflight example: gut and mind');
  await page.getByLabel('Slide content (one revealable point per line)').fill('**First example line**\n~ *Second example line*');
  await page.getByLabel('Private speaker notes').fill('Synthetic private note');
  await page.getByLabel('Slide sources and citations').fill('Example study (2020)');
  await page.getByLabel('Figure layout').selectOption('wide');
  await page.getByLabel('Add slide figure').setInputFiles({name:'source-figure.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAGUlEQVR4nGMs7KlmIAUwkaR6VMOohiGlAQCw0gGYqw/vQAAAAABJRU5ErkJggg==','base64')});
  await page.getByRole('button',{name:'Remove figure 1',exact:true}).waitFor();
  await page.getByRole('button',{name:'+ Draw a curve',exact:true}).click();
  await prompt.fill('Draw a test curve');await page.getByLabel('Countdown mode').selectOption('custom');await page.getByLabel('Seconds (1–3600)').fill('45');
  await page.screenshot({path:out+'/02-curve-editor.png'});
  await page.getByRole('button',{name:'+ Point map',exact:true}).click();
  await prompt.fill('Test anatomy image');
  // A small 16x16 PNG is sufficient to check upload and round-trip persistence.
  await page.locator('input[type=file][accept="image/png,image/jpeg,image/gif,image/webp"]').setInputFiles({name:'test.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAGUlEQVR4nGMs7KlmIAUwkaR6VMOohiGlAQCw0gGYqw/vQAAAAABJRU5ErkJggg==','base64')});
  await page.getByRole('button',{name:'Use body silhouette'}).waitFor();
  await page.getByRole('button',{name:'Save & Close'}).click();
  await page.getByRole('heading',{name:'Presentation slide editor'}).waitFor({state:'hidden'});
  await page.getByLabel('Presentation title').fill('Preflight saved deck');
  await page.getByRole('status').filter({hasText:'Saved on this device'}).waitFor();
  await page.reload();await page.getByLabel('Presentation title').waitFor();
  assert.equal(await page.getByLabel('Presentation title').inputValue(),'Preflight saved deck');
  await page.getByRole('button',{name:'Edit slides'}).click();
  assert.equal(await prompt.inputValue(),'Preflight example: gut and mind');assert.equal(await page.getByLabel('Figure layout').inputValue(),'wide');
  await page.getByRole('dialog').getByText('Draw a test curve',{exact:true}).click();assert.equal(await page.getByLabel('Seconds (1–3600)').inputValue(),'45');
  await page.getByRole('dialog').getByText('Test anatomy image',{exact:true}).click();await page.getByRole('button',{name:'Use body silhouette'}).waitFor();
  await page.getByRole('button',{name:'Save & Close'}).click();await page.getByRole('heading',{name:'Presentation slide editor'}).waitFor({state:'hidden'});
  const downloaded=page.waitForEvent('download');await page.getByRole('button',{name:'Backup',exact:true}).click();const download=await downloaded;
  const file=out+'/synthetic.gutmind.json';await download.saveAs(file);
  const backup=JSON.parse(await readFile(file,'utf8'));assert.equal(backup.content.title,'Preflight saved deck');assert.equal(backup.content.questions.length,5);
  assert.equal(backup.content.questions[0].figureLayout,'wide');
  assert.equal(backup.content.questions[0].sourceNotes,'Synthetic private note');assert.equal(backup.content.questions[0].slideSources,'Example study (2020)');assert.match(backup.content.questions[0].textImages[0].media,/^data:image\/png;base64,/);
  assert.equal(backup.content.questions[3].timerSeconds,45);assert.match(backup.content.questions[4].mapImage,/^data:image\/png;base64,/);
  await page.getByRole('button',{name:'Duplicate',exact:true}).click();await page.getByLabel('Presentation title').evaluate(el=>el.value);await page.waitForFunction(()=>document.querySelector('input[maxlength="160"]')?.value==='Preflight saved deck — copy');
  await page.locator('input[type=file][accept=".json,application/json"]').setInputFiles(file);
  await page.waitForFunction(()=>document.querySelector('input[maxlength="160"]')?.value==='Preflight saved deck');
  await page.getByRole('button',{name:'Edit slides'}).click();assert.equal(await prompt.inputValue(),'Preflight example: gut and mind');
  await page.getByRole('button',{name:'+ 3D brain anatomy',exact:true}).click();
  await enabled(page.getByRole('button',{name:'Rotate left',exact:true}));
  await page.getByRole('button',{name:'Rotate left',exact:true}).click();await page.getByRole('button',{name:'Zoom +',exact:true}).click();
  await page.screenshot({path:out+'/03-anatomy-editor.png'});
  await page.getByRole('button',{name:'Save & Close'}).click();await page.getByRole('heading',{name:'Presentation slide editor'}).waitFor({state:'hidden'});
  await page.getByRole('button',{name:'Version history'}).click();await page.getByRole('button',{name:'Restore',exact:true}).last().waitFor();
  page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Restore',exact:true}).last().click();
  await page.getByRole('status').filter({hasText:'Saved on this device'}).waitFor();
  await page.waitForFunction(()=>document.querySelector('input[maxlength="160"]')?.value==='Gut & brain — practice deck');
  await page.screenshot({path:out+'/04-saved-library.png'});
  await page.getByRole('button',{name:'Present',exact:true}).click();
  await page.locator('.gm-slide-title').waitFor();await page.evaluate(()=>document.fonts.ready);assert.equal(await page.locator('.gm-slide-title').evaluate(el=>getComputedStyle(el).color),'rgb(0, 99, 166)');assert.ok(await page.evaluate(()=>document.fonts.check('600 20px "Source Sans 3"')));
  const phone=page.frameLocator('iframe[title="Student phone preview"]');
  await phone.getByText('Participant 1 · Preview').waitFor();
  await page.getByRole('button',{name:'Reveal next line'}).click();
  await phone.getByText('Stress involves appraisal and physiological responses.',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Reveal next line'}).click();
  await page.getByRole('button',{name:'Reveal next line'}).click();
  await page.getByRole('button',{name:'Next slide',exact:true}).click();
  await phone.getByRole('button',{name:'Submit prediction'}).waitFor();
  const svg=phone.locator('svg[aria-label="Prediction graph"]');
  await svg.scrollIntoViewIfNeeded();const box=await svg.boundingBox();assert.ok(box);
  await page.mouse.move(box.x+box.width*.15,box.y+box.height*.7);await page.mouse.down();
  await page.mouse.move(box.x+box.width*.5,box.y+box.height*.3,{steps:10});
  await page.mouse.move(box.x+box.width*.85,box.y+box.height*.65,{steps:10});await page.mouse.up();
  await phone.getByRole('button',{name:'Submit prediction'}).click();
  await page.getByRole('status').filter({hasText:'1/1 completed'}).waitFor();
  await phone.getByRole('button',{name:'Thumbs up'}).click();
  await page.getByText('👍 1',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Add demo responses'}).click();
  await page.getByRole('status').filter({hasText:'15/15 completed'}).waitFor();
  await page.getByText('15 predictions',{exact:true}).waitFor(); // live, before reveal
  assert.equal(await phone.getByText('15 predictions',{exact:true}).count(),0);
  await page.getByRole('button',{name:'Reveal results'}).click();
  await phone.getByText('15 predictions',{exact:true}).waitFor();
  await page.screenshot({path:out+'/05-presenter-and-phone.png'});
  await page.getByRole('button',{name:'Edit current slide'}).click();
  await prompt.waitFor();assert.equal(await prompt.inputValue(),'Predict the cortisol response');
  await page.getByRole('button',{name:'Save & Close'}).click();
  // Reopen the edited synthetic deck with a saved figure; verify both presenter and phone.
  await page.getByRole('heading',{name:'Presentation slide editor'}).waitFor({state:'hidden'});
  await page.getByRole('button',{name:'Edit slides'}).click();
  await prompt.waitFor();await page.getByLabel('Private speaker notes').fill('Private note not for phone');
  await page.getByLabel('Add slide figure').setInputFiles({name:'rehearsal-figure.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAGUlEQVR4nGMs7KlmIAUwkaR6VMOohiGlAQCw0gGYqw/vQAAAAABJRU5ErkJggg==','base64')});
  await page.getByRole('button',{name:'Remove figure 1',exact:true}).waitFor();
  await page.getByRole('button',{name:'Present this slide'}).click();
  await phone.getByRole('img',{name:'rehearsal-figure.png',exact:true}).waitFor();
  assert.equal(await phone.getByText('Private note not for phone',{exact:true}).count(),0);
  await page.getByRole('button',{name:'Edit current slide'}).click();await page.getByRole('button',{name:'+ Word Cloud',exact:true}).click();await prompt.fill('Live cloud verification');await page.getByLabel('Countdown mode').selectOption('off');
  await page.getByRole('button',{name:'Present this slide'}).click();const word=phone.getByPlaceholder('e.g. Stress, recovery, support…');await word.fill('stress');await word.press('Enter');
  const cloud=page.getByRole('img',{name:'Live frequency word cloud'});await cloud.locator('[data-cloud-word]').filter({hasText:'stress'}).waitFor();await word.fill('recovery');await word.press('Enter');await cloud.locator('[data-cloud-word]').filter({hasText:'recovery'}).waitFor();await word.fill('stress');await word.press('Enter');await page.getByText('3 submissions · 2 unique',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Add demo responses'}).click();await page.screenshot({path:out+'/06-live-word-cloud.png'});
  await page.getByRole('button',{name:'Edit current slide'}).click();await page.getByLabel('Response visibility').selectOption('reveal');await page.getByRole('button',{name:'Present this slide'}).click();await word.fill('independent');await word.press('Enter');await page.getByText('Responses are hidden',{exact:true}).waitFor();assert.equal(await cloud.count(),0);await page.getByRole('button',{name:'Reveal results'}).click();await cloud.locator('[data-cloud-word]').filter({hasText:'independent'}).waitFor();
  // Verify a full-screen viewport (not the old 1100px cap).
  await page.getByRole('button',{name:'Full screen',exact:true}).click();
  await page.waitForFunction(()=>!!document.fullscreenElement);
  await page.waitForFunction(()=>{const v=document.querySelector('.gm-slide-viewport'),c=document.querySelector('.gm-slide-canvas'),s=document.querySelector('.gm-stage-content');if(!v||!c||!s)return false;const a=v.getBoundingClientRect(),b=c.getBoundingClientRect(),d=s.getBoundingClientRect();return b.width>1100&&Math.abs(b.width/b.height-16/9)<.02&&d.top>=b.top-1&&d.bottom<=b.bottom+1&&v.scrollHeight<=v.clientHeight+1;});
  await page.getByRole('button',{name:'Exit full screen'}).click();await page.waitForFunction(()=>!document.fullscreenElement);
  // Whole-body sequence and responsive phone diagram.
  await page.getByRole('button',{name:'Edit current slide'}).click();
  await page.getByRole('button',{name:'+ Sequence (5 stages)',exact:true}).click();
  await page.getByRole('button',{name:'Present this slide'}).click();
  await page.locator('.gm-hpa-figure svg').waitFor();
  await page.getByText('BODY OVERVIEW',{exact:true}).waitFor();
  await phone.getByText('BODY OVERVIEW',{exact:true}).waitFor();
  await page.screenshot({path:out+'/07-body-sequence.png'});
  // New medial atlas template; choose a real rendered structure and receive private feedback.
  await page.getByRole('button',{name:'Edit current slide'}).click();
  await page.getByRole('button',{name:'+ 3D brain anatomy',exact:true}).click();
  assert.equal(await page.getByLabel('Anatomical view').inputValue(),'medial-left');
  await enabled(page.getByRole('button',{name:'Rotate left',exact:true}));
  // Simulate atlas download failure, then recover with the real local asset.
  const blockedAtlas='**/atlas/brain.glb';await page.route(blockedAtlas,route=>route.abort('failed'));
  await page.getByRole('button',{name:'Present this slide'}).click();
  const check=phone.getByRole('button',{name:'Check location',exact:true});await check.waitFor();
  await phone.getByText('3D anatomy unavailable',{exact:true}).waitFor();assert.equal(await check.isEnabled(),false);
  await page.unroute(blockedAtlas);await phone.getByRole('button',{name:'Retry',exact:true}).click();
  await enabled(phone.getByRole('button',{name:'Rotate left',exact:true}));
  await phone.getByRole('button',{name:'Sagittal reference',exact:true}).click();await phone.getByRole('img',{name:/Midsagittal illustration/}).waitFor();await page.screenshot({path:out+'/10-sagittal-reference.png'});await phone.getByRole('button',{name:'3D model',exact:true}).click();
  const canvas=phone.locator('canvas');await canvas.scrollIntoViewIfNeeded();
  const brainBox=await canvas.boundingBox();assert.ok(brainBox);
  for(const [x,y] of [[.5,.5],[.4,.4],[.6,.4],[.5,.3],[.4,.6],[.6,.6],[.5,.65]]){await page.mouse.click(brainBox.x+brainBox.width*x,brainBox.y+brainBox.height*y);if(await check.isEnabled())break;}
  assert.ok(await check.isEnabled(),'No selectable atlas mesh visible in medial view');
  await check.click();await phone.getByText('Correct anatomy is highlighted in green.',{exact:false}).waitFor();
  assert.equal(await phone.getByLabel('Show highlighted structures through surrounding anatomy').isChecked(),true);
  await phone.getByLabel('Show highlighted structures through surrounding anatomy').uncheck();await phone.getByLabel('Show highlighted structures through surrounding anatomy').check();
  await page.screenshot({path:out+'/08-medial-brain-feedback.png'});
  // The actual anterior-pituitary wording enables the fixed-view alternative.
  await page.getByRole('button',{name:'Edit current slide'}).click();await page.getByRole('button',{name:'+ 3D brain anatomy',exact:true}).click();
  // Use the existing editor fields for the synthetic copy; no real presentation data enters CI.
  await page.getByLabel('Question / slide title').fill('Locate the anterior pituitary');
  // Select the real atlas target, not a new answer key.
  await page.getByRole('button',{name:'Present this slide'}).click();
  await phone.getByRole('button',{name:'Use lightweight 2D anatomical map'}).click();
  const flatMap=phone.getByRole('img',{name:'Interactive fixed anatomical atlas projection'});await flatMap.waitFor();
  const {sample}=await import('./scripts/projection-test-helper.mjs');const pick2=sample('detail',10),flatBox=await flatMap.boundingBox();await flatMap.click({position:{x:pick2.x*flatBox.width,y:pick2.y*flatBox.height}});
  await enabled(phone.getByRole('button',{name:'Check location',exact:true}));await page.screenshot({path:out+'/13-flat-anatomy.png'});
  // A real midsagittal map, independent of WebGL picking.
  await page.getByRole('button',{name:'Edit current slide'}).click();await page.getByRole('button',{name:'+ 3D brain anatomy',exact:true}).click();
  await page.getByLabel('Anatomical view').selectOption('sagittal-map');
  await page.getByLabel('Hypothalamus (approximate region)',{exact:true}).check();
  await page.getByRole('button',{name:'Present this slide'}).click();
  const sagittal=phone.getByRole('img',{name:'Interactive midsagittal anatomy'});
  await sagittal.waitFor();await sagittal.scrollIntoViewIfNeeded();
  const local=await sagittal.evaluate(el=>{const p=el.createSVGPoint();p.x=540;p.y=370;const r=p.matrixTransform(el.getScreenCTM()),b=el.getBoundingClientRect();return {x:r.x-b.left,y:r.y-b.top};});
  await sagittal.click({position:local});
  await enabled(phone.getByRole('button',{name:'Check location',exact:true}));
  await phone.getByRole('button',{name:'Check location',exact:true}).click();
  await phone.getByText('Not quite - you selected Thalamus',{exact:true}).waitFor();
  await phone.getByText('Accepted teaching region highlighted in green.',{exact:false}).waitFor();
  await page.screenshot({path:out+'/12-clickable-sagittal.png'});
  // Compare a reference curve, but only after closing the prediction.
  await page.getByRole('button',{name:'Edit current slide'}).click();await page.getByRole('button',{name:'+ Draw a curve',exact:true}).click();await page.getByRole('button',{name:'Use illustrative cortisol example'}).click();
  await page.getByRole('button',{name:'Present this slide'}).click();await phone.getByRole('button',{name:'Submit prediction'}).waitFor();await page.getByRole('button',{name:'Add demo responses'}).click();assert.equal(await page.locator('[data-reference-curve]').count(),0);await page.getByRole('button',{name:'Reveal results'}).click();await page.locator('[data-reference-curve]').waitFor();await phone.locator('[data-reference-curve]').waitFor();await page.screenshot({path:out+'/09-reference-curve.png'});
  await page.getByRole('button',{name:'Edit current slide'}).click();await page.getByRole('button',{name:'+ Stress & recovery',exact:true}).click();
  assert.equal(await page.getByLabel('Simulation model',{exact:true}).inputValue(),'recovery');await page.getByLabel('Participation mode').selectOption('explore');
  await page.getByRole('button',{name:'Present this slide'}).click();await phone.getByText('Explore at your own pace. Nothing is submitted.',{exact:true}).waitFor();assert.equal(await phone.getByRole('button',{name:'Submit my scenario'}).count(),0);
  const marker=phone.locator('[data-stressor-marker]');assert.equal(await marker.count(),4);
  await phone.getByRole('slider',{name:'Number of stressors'}).fill('11');await phone.getByRole('slider',{name:'Recovery speed'}).fill('0');await phone.locator('[data-stressor-marker]').nth(10).waitFor();assert.equal(await marker.count(),11);assert.equal(await page.locator('[data-stressor-marker]').count(),4);
  await page.getByRole('button',{name:'Full screen',exact:true}).click();await page.waitForFunction(()=>!!document.fullscreenElement);await page.waitForFunction(()=>{const a=document.querySelector('.gm-slide-canvas').getBoundingClientRect(),b=document.querySelector('.gm-stage-content').getBoundingClientRect();return b.bottom<=a.bottom+1&&a.width/a.height>1.77&&a.width/a.height<1.79;});await page.screenshot({path:out+'/11-exploration-fullscreen.png'});await page.getByRole('button',{name:'Exit full screen'}).click();
  await page.getByRole('button',{name:'Library',exact:true}).click();
  // Import two actual PNG pages; preserve original bytes and natural page order.
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAGUlEQVR4nGMs7KlmIAUwkaR6VMOohiGlAQCw0gGYqw/vQAAAAABJRU5ErkJggg==','base64');
  await page.getByLabel('Import destination').selectOption('new');
  await page.getByLabel('Choose slide images').setInputFiles([{name:'10.png',mimeType:'image/png',buffer:png},{name:'2.png',mimeType:'image/png',buffer:png}]);
  await page.waitForFunction(()=>document.querySelector('input[maxlength="160"]')?.value==='Imported Canva presentation');
  await page.getByRole('button',{name:'Present',exact:true}).click();
  const artwork=page.locator('.gm-slide-artwork');await artwork.waitFor();
  assert.equal(await artwork.getAttribute('src'),'data:image/png;base64,'+png.toString('base64'));
  assert.equal(await artwork.getAttribute('alt'),'2');
  await page.getByRole('button',{name:'Next slide',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.gm-slide-artwork')?.getAttribute('alt')==='10');
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);assert.deepEqual(sessionRequests,[]);
 }catch(e){await page.screenshot({path:out+'/failure.png'}).catch(()=>{});throw e;}
});
