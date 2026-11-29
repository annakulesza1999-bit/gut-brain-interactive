// Synthetic regression fixture: no private lecture content or research figures.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {researchTemplate} from './src/researchActivities.js';
const {chromium,webkit}=await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href);
const engine=process.env.GM_BROWSER==='webkit'?webkit:chromium;
const url='http://127.0.0.1:8765/editor-preview.html';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
test('reviewer layouts: captions, colors, comparisons, study findings, links, matched figures and phone fit', {timeout:180000}, async t=>{
 await mkdir('preview-test-output',{recursive:true});
 const server=spawn('python3',['dist-preview/open-preview.py'],{env:{...process.env,GM_NO_BROWSER:'1'},stdio:['ignore','pipe','pipe']});t.after(()=>server.kill());
 let ready=false;for(let i=0;i<60;i++){try{if((await fetch(url)).ok){ready=true;break;}}catch{}await wait(100);}assert.ok(ready);
 const browser=await engine.launch({headless:true});t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:1366,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(url);await page.getByRole('heading',{name:'My presentations'}).waitFor();
 const media=await page.evaluate(()=>{
  function raster(w,h){const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,w,h);x.strokeStyle='#0063A6';x.lineWidth=4;x.strokeRect(4,4,w-8,h-8);x.fillStyle='#032138';x.font='22px sans-serif';x.fillText('Synthetic geometry fixture',20,35);return c.toDataURL('image/png');}
  return {wide:raster(1057,375),portrait:raster(825,516),matched:raster(897,432)};
 });
 const text=(question,body,extra={})=>({type:'text',question,body,revealMode:'all',slideSources:'Synthetic source',sourceNotes:'PRIVATE SYNTHETIC NOTE',...extra});
 const img=(m,alt,hideCaption=false)=>({media:media[m],alt,hideCaption});
 const referenceFixture=lengths=>lengths.map((n,i)=>{const ending=' https://doi.org/10.0000/synthetic-example-'+i;const words='Example, A. B., Contributor, C. D., and Colleague, E. F. (2025). Synthetic article title, methodology, analysis and teaching interpretation. Example Journal of Classroom Research, 12(4), 123–456. ';return '@ '+words.repeat(4).slice(0,n-ending.length-2).trim()+ending;}).join('\n');
 const questions=[
 text('Cover fixture','~ Synthetic course',{slideLayout:'cover',slideSources:''}),
 text('Appraisal fixture','!red **Threat interpretation**\n> Example response\n!green **Benign interpretation**\n> Alternative response'),
 text('Visible centered caption','First explanatory point',{textImages:[img('portrait','Visible descriptive caption')]}),
 text('Hidden visual caption','First explanatory point',{textImages:[img('portrait','Accessible figure description',true)]}),
 text('Side by side comparison','! **Condition A**\nFirst property\nSecond property\n~ Example A\n! **Condition B**\nFirst property\nSecond property\n~ Example B\n? Compare the conditions',{slideLayout:'comparison'}),
 text('Study finding A','@ Group A n = 30 | Group B n = 30\n**Illustrative finding:** this is a synthetic conclusion under the figure.',{slideLayout:'finding',figureLayout:'wide',textImages:[img('wide','Wide synthetic chart',true)]}),
 text('Study finding B','@ Group A n = 30 | Group B n = 30\nIllustrative outcome associated with one factor; **another factor showed an opposite association**.',{slideLayout:'finding',figureLayout:'wide',textImages:[img('portrait','Second synthetic chart',true)]}),
 text('Matched figures','**First property:** example information\n**Second property:** example information\n**Third property:** example information',{figureLayout:'large',textImages:[img('matched','First figure',true)],slideSources:''}),
 text('Matched figures','**First property:** example information\n**Second property:** example information\n**Third property:** example information',{figureLayout:'large',textImages:[img('matched','Second figure',true)],slideSources:'Synthetic source'}),
 text('Homework fixture','**Watch one of these lectures:**\n! [Option one](https://example.com/lecture-one)\nExample speaker\n~ Approx. 60 min\n! [Option two](https://example.com/lecture-two)\nExample speaker\n~ Approx. 45 min\n! **After watching:**\n> Question one\n> Question two',{slideLayout:'homework'}),
 {...researchTemplate('prediction','scatter'),question:'Prediction fixture',researchGraded:true,researchCorrect:2,researchParticipation:true},
 {type:'wordcloud',wordcloudMode:'open',question:'Reflection fixture'},
 text('Dense references 1',referenceFixture([372,437,247,322,299,290,261,99,363]),{slideSources:''}),
 text('Dense references 2',referenceFixture([244,190,184,330,266,62,173,214,294]),{slideSources:''})
 ].map((q,i)=>({options:[],correctAnswer:null,scoringMode:'simple',timerSeconds:0,...q,id:i+1}));
 await page.locator('input[type=file][accept=".json,application/json"]').setInputFiles({name:'reviewer-layout-fixture.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({format:'gut-mind-presentation',schemaVersion:1,content:{title:'Synthetic reviewer fixture',questions,settings:{timerDuration:0}},history:[]}))});
 await page.waitForFunction(()=>document.querySelector('input[maxlength="160"]')?.value==='Synthetic reviewer fixture');
 await page.getByRole('button',{name:'Present',exact:true}).click();
 const nav=page.locator('aside').first(),stage=page.locator('.gm-stage-content'),toggle=page.getByRole('button',{name:'Student phone',exact:true}),phone=page.frameLocator('iframe[title="Student phone preview"]');
 if(await toggle.getAttribute('aria-pressed')!=='true')await toggle.click();
 await phone.getByLabel('Nickname').fill('Layout Tester');await phone.getByRole('button',{name:'Join practice'}).click();
 const frame=page.frames().find(f=>f.url().includes('participant-preview=1'));assert.ok(frame);
 async function go(i){await nav.locator('button').nth(i).click();await stage.getByRole('heading',{name:questions[i].question,exact:true}).waitFor();await phone.getByRole('heading',{name:questions[i].question,exact:true}).waitFor();}
 async function phoneFit(){
  for(const w of [320,375,390,430]){
   await page.locator('iframe[title="Student phone preview"]').evaluate((el,w)=>{el.style.width=(w+12)+'px';el.style.maxWidth='none';},w);
   await frame.waitForFunction(w=>innerWidth===w,w);
   const m=await frame.evaluate(()=>({w:innerWidth,scroll:document.documentElement.scrollWidth}));
   assert.ok(m.scroll<=m.w+1,'Phone overflow: '+JSON.stringify(m));
  }
 }
 async function stageFit(name){
  await page.evaluate(()=>document.fonts.ready);await wait(160);
  const m=await stage.evaluate(s=>{const c=s.closest('.gm-slide-canvas'),a=c.getBoundingClientRect(),b=s.getBoundingClientRect();return {fit:Number(c.parentElement.dataset.fitScale),left:b.left-a.left,right:b.right-a.right,bottom:b.bottom-a.bottom,ratio:a.width/a.height};});
  assert.ok(m.left>=-2&&m.right<=2&&m.bottom<=2&&Math.abs(m.ratio-16/9)<.02&&m.fit>=.8,name+' '+JSON.stringify(m));
 }
 async function snap(name){await stage.screenshot({path:'preview-test-output/reviewer-'+(process.env.GM_BROWSER||'chromium')+'-'+name+'.png',timeout:5000});}
 await go(0);assert.equal(await stage.locator('.gm-cover-slide').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(0, 99, 166)');assert.equal(await stage.locator('.gm-slide-title').evaluate(el=>getComputedStyle(el).color),'rgb(255, 255, 255)');
 await go(1);assert.equal(await stage.locator('.gm-negative-appraisal strong').evaluate(el=>getComputedStyle(el).color),'rgb(167, 45, 50)');assert.equal(await stage.locator('.gm-positive-appraisal strong').evaluate(el=>getComputedStyle(el).color),'rgb(39, 104, 61)');await phoneFit();await stageFit('appraisal');await snap('appraisal');
 await go(2);assert.equal(await stage.locator('figcaption').evaluate(el=>getComputedStyle(el).textAlign),'center');await phoneFit();
 await go(3);assert.equal(await stage.locator('figcaption').count(),0);await stage.getByRole('img',{name:'Accessible figure description'}).waitFor();await phone.getByRole('img',{name:'Accessible figure description'}).waitFor();assert.equal(await phone.locator('figcaption').count(),0);
 await go(4);const columns=stage.locator('.gm-comparison-columns>div');assert.equal(await columns.count(),2);let a=await columns.nth(0).boundingBox(),b=await columns.nth(1).boundingBox();assert.ok(b.x>a.x+a.width-1&&Math.abs(b.y-a.y)<2);assert.equal(await phone.getByText('PRIVATE SYNTHETIC NOTE',{exact:true}).count(),0);
 await phoneFit();const pcols=phone.locator('.gm-comparison-columns>div');a=await pcols.nth(0).boundingBox();b=await pcols.nth(1).boundingBox();assert.ok(b.y>=a.y+a.height-1);await stageFit('comparison');await snap('comparison');
 for(const i of [5,6]){await go(i);await stage.locator('.gm-slide-figures img').waitFor();const bounds=await stage.evaluate(s=>{const r=x=>s.querySelector(x).getBoundingClientRect();const top=r('.gm-sample-line'),figure=r('.gm-slide-figures'),bottom=r('.gm-finding-conclusion'),footer=r('.gm-slide-sources');return {top:top.bottom,figTop:figure.top,figBottom:figure.bottom,bottom:bottom.top,conclusionBottom:bottom.bottom,footer:footer.top,center:getComputedStyle(s.querySelector('.gm-finding-conclusion')).textAlign,textOffset:(()=>{const span=s.querySelector('.gm-finding-conclusion li>span'),range=document.createRange();range.selectNodeContents(span);const t=range.getBoundingClientRect(),l=span.closest('li').getBoundingClientRect();return Math.abs((t.left+t.right-l.left-l.right)/2);})(),display:getComputedStyle(s.querySelector('.gm-finding-conclusion li')).display};});assert.ok(bounds.top<=bounds.figTop+1&&bounds.figBottom<=bounds.bottom+1&&bounds.conclusionBottom<=bounds.footer+1&&bounds.center==='center'&&bounds.display==='block'&&bounds.textOffset<=2,JSON.stringify(bounds));await phoneFit();await stageFit('finding '+i);await snap('finding-'+i);}
 const geometry=async()=>{await stage.locator('img').waitFor();await wait(200);return stage.locator('img').evaluate(i=>{const a=i.getBoundingClientRect(),c=i.closest('.gm-slide-canvas').getBoundingClientRect();return {x:a.x-c.x,y:a.y-c.y,w:a.width,h:a.height};});};
 await go(7);const first=await geometry();await go(8);const second=await geometry();for(const k of ['x','y','w','h'])assert.ok(Math.abs(first[k]-second[k])<=2,'Matched figure moved: '+k+' '+JSON.stringify({first,second}));
 await go(9);const link=stage.getByRole('link',{name:'Option one'});assert.equal(await link.getAttribute('href'),'https://example.com/lecture-one');assert.equal(await link.getAttribute('target'),'_blank');assert.match(await link.getAttribute('rel'),/noopener/);assert.equal(await stage.getByRole('link').count(),2);assert.equal(await phone.getByRole('link').count(),2);await phoneFit();await stageFit('homework');await snap('homework');
 await go(10);const chart=stage.getByRole('img',{name:'No clear association; illustrative graph, not observed data'});await chart.waitFor();const points=await chart.locator('circle').evaluateAll(nodes=>nodes.map(n=>[Number(n.getAttribute('cx')),Number(n.getAttribute('cy'))]));assert.equal(points.length,19);const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]),mean=a=>a.reduce((s,v)=>s+v,0)/a.length;const correlation=(a,b)=>{const ma=mean(a),mb=mean(b);return a.reduce((s,v,i)=>s+(v-ma)*(b[i]-mb),0)/Math.sqrt(a.reduce((s,v)=>s+(v-ma)**2,0)*b.reduce((s,v)=>s+(v-mb)**2,0));};assert.ok(Math.max(...ys)-Math.min(...ys)>=65&&Math.max(...xs)-Math.min(...xs)>=140);assert.ok(new Set(xs).size<xs.length,'Points should not be uniformly spaced');assert.ok(Math.abs(correlation(xs,ys))<.1&&Math.abs(correlation(xs.map(x=>(x-mean(xs))**2),ys))<.1,'Neutral plot shows a linear or quadratic trend');await phoneFit();await snap('prediction');
 await go(11);const response=phone.getByPlaceholder('Type your response…');await response.fill('A complete sentence for the reflection.');await response.press('Enter');await phone.getByText('A complete sentence for the reflection.',{exact:true}).waitFor();await phoneFit();
 for(const i of [12,13]){await go(i);await phoneFit();await stageFit('dense references '+i);const metrics=await stage.evaluate(s=>{const c=s.closest('.gm-slide-canvas'),a=c.getBoundingClientRect(),scale=a.width/1280,fit=Number(c.parentElement.dataset.fitScale);return [...s.querySelectorAll('.gm-sample-line')].map(li=>({bottom:li.getBoundingClientRect().bottom-a.bottom,right:li.getBoundingClientRect().right-a.right,font:parseFloat(getComputedStyle(li).fontSize)*fit,visible:li.getBoundingClientRect().height>0}));});assert.equal(metrics.length,9);assert.ok(metrics.every(m=>m.visible&&m.bottom<=2&&m.right<=2&&m.font>=13.6),JSON.stringify(metrics));await snap('references-'+i);}
 assert.deepEqual(errors,[]);
 console.log('Verified reviewer-specific layouts and mobile widths 320–430 in '+(process.env.GM_BROWSER||'chromium'));
});
