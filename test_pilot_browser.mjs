import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {createServer as createHttpServer,request} from 'node:http';
import {once} from 'node:events';
import {pathToFileURL} from 'node:url';
import {randomBytes} from 'node:crypto';
const {chromium,webkit,firefox}=await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href);
const delay=ms=>new Promise(r=>setTimeout(r,ms));
test('private pilot: actual presenter and independent phones, invite, nickname, continuous admission, points and reconnect', {timeout:210000},async t=>{
 const listener=createServer();listener.listen(0,'127.0.0.1');await once(listener,'listening');const port=listener.address().port;await new Promise(r=>listener.close(r));
 const url='http://127.0.0.1:'+port,secret=randomBytes(32).toString('hex');
 const server=spawn(process.execPath,['server/index.js'],{env:{...process.env,NODE_ENV:'test',PORT:String(port),GM_PILOT_TEST:'1',GM_PUBLIC_ORIGIN:url,GM_PRESENTER_SECRET:secret},stdio:['ignore','pipe','pipe']});t.after(()=>server.kill());
 let ready=false;for(let i=0;i<80;i++){try{if((await fetch(url+'/api/info')).ok){ready=true;break;}}catch{}await delay(100);}assert.ok(ready);
 const engine=({chromium,webkit,firefox})[process.env.GM_BROWSER||'chromium'];assert.ok(engine);const browser=await engine.launch({headless:true});t.after(()=>browser.close());
 const hostContext=await browser.newContext({viewport:{width:1366,height:900}}),host=await hostContext.newPage();
 const studentContext=await browser.newContext({viewport:{width:390,height:720},...(process.env.GM_BROWSER==='firefox'?{}:{isMobile:true}),hasTouch:true});let phone=await studentContext.newPage();
 const guestContext=await browser.newContext({viewport:{width:390,height:720}}),guest=await guestContext.newPage();
 const errors=[],networkDiagnostics=[];let faultUntil=0;
 function capture(page,label){page.on('pageerror',e=>{const message=e.message;const expected=process.env.GM_BROWSER==='webkit'&&label==='phone'&&Date.now()<=faultUntil&&message.includes('/127.0.0.1:'+port+'/socket.io/')&&message.includes('transport=polling')&&message.endsWith('due to access control checks.');if(expected){networkDiagnostics.push({label,kind:'WebKit polling error during deliberate outage'});}else errors.push({label,message});});}
 capture(host,'host');capture(phone,'phone');capture(guest,'guest');
 // Actual loopback HTTP proxy (synthetic only), refusing all WebSocket upgrades.
 // Forward the canonical test origin to the protected upstream server.
 let rejectedUpgrades=0,pollingResponses=0,flatBytes=0,flatTransferMs=0;
 // Limit each flat asset response to 48 KiB/s plus 300 ms initial latency.
 // Only the synthetic guest is throttled; the host and original participant are unaffected.
 async function pacedMap(upstream,res){const start=Date.now();try{await delay(300);for await(const chunk of upstream){for(let i=0;i<chunk.length;i+=6144){if(res.destroyed)return;const piece=chunk.subarray(i,i+6144);await delay(Math.ceil(piece.length/49152*1000));if(res.destroyed)return;res.write(piece);flatBytes+=piece.length;}}if(!res.destroyed)res.end();flatTransferMs=Math.max(flatTransferMs,Date.now()-start);}catch{if(!res.destroyed)res.destroy();}}
 const proxy=createHttpServer((req,res)=>{const h={...req.headers,host:new URL(url).host};if(h.origin)h.origin=url;const upstream=request(url+req.url,{method:req.method,headers:h},r=>{if(req.url.includes('transport=polling')&&r.statusCode===200)pollingResponses++;res.writeHead(r.statusCode,r.headers);if(req.url.startsWith('/atlas/flat/')&&r.statusCode===200){void pacedMap(r,res);}else r.pipe(res);});upstream.on('error',()=>{if(!res.headersSent)res.writeHead(502);res.end();});req.pipe(upstream);});
 proxy.on('upgrade',(req,s)=>{rejectedUpgrades++;s.end('HTTP/1.1 403 Forbidden\\r\\nConnection: close\\r\\nContent-Length: 0\\r\\n\\r\\n'.replaceAll('\\r','\r').replaceAll('\\n','\n'));});
 proxy.listen(0,'127.0.0.1');await once(proxy,'listening');const guestOrigin='http://127.0.0.1:'+proxy.address().port;t.after(()=>{proxy.closeAllConnections();proxy.close();});
 const diagnostics=[];guest.on('console',m=>{if(/\\[Socket\\]/.test(m.text()))diagnostics.push(m.text().replace(/ID: .*/,'ID: [redacted]'));});guest.on('response',r=>{if(r.url().includes('/socket.io/'))diagnostics.push('socket HTTP '+r.status());});guest.on('requestfailed',r=>{if(r.url().includes('/socket.io/'))diagnostics.push('socket request '+r.failure()?.errorText);});
 const qs=[{id:1,type:'text',question:'Pilot introduction',body:'Synthetic testing only.',revealMode:'all',options:[],correctAnswer:null},{id:2,type:'mcq',question:'Pilot question',options:['Wrong','Correct'],correctAnswer:1},{id:3,type:'mcq',question:'Skip without reveal',options:['Wrong','Correct'],correctAnswer:1},{id:4,type:'text',question:'Pilot ending',body:'Thank you.',revealMode:'all',options:[],correctAnswer:null},{id:5,type:'brain',question:'Locate the anterior pituitary',brainView:'medial-left',brainAtlas:'brainproject-2929e94f521a8ddceab26bc100a98dc06b0da060',brainTargets:[10],brainPoints:1,brainTolerance:0,brainGraded:true,brainFeedback:true,brainExplanation:'Synthetic test: anterior pituitary.',options:[],correctAnswer:null,timerSeconds:90}].map(q=>({...q,scoringMode:'simple',timerSeconds:q.timerSeconds??0}));
 await host.goto(url);await host.getByRole('button',{name:'Open presenter studio'}).click();await host.getByLabel('Presenter name').fill('Pilot presenter');assert.equal(await host.getByLabel('Presenter name').evaluate(el=>getComputedStyle(el).color),'rgb(3, 33, 56)');await host.getByLabel('Presenter access secret').fill('wrong');
 await host.locator('input[type=file][accept=".json,application/json"]').setInputFiles({name:'pilot-fixture.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({format:'gut-mind-presentation',schemaVersion:1,content:{title:'Synthetic pilot fixture',questions:qs,settings:{timerDuration:0}},history:[]}))});
 await host.waitForFunction(()=>document.querySelector('input[maxlength="160"]')?.value==='Synthetic pilot fixture');
 await host.getByRole('button',{name:'Continue to Trainer Dashboard'}).click();await host.getByText('Presenter access denied.',{exact:true}).waitFor();
 await host.getByLabel('Presenter access secret').fill(secret);await host.getByRole('button',{name:'Continue to Trainer Dashboard'}).click();await host.getByRole('heading',{name:'Your live learning session'}).waitFor();
 await host.getByRole('button',{name:'QR Code',exact:true}).click();
 const link=await host.getByText(new RegExp('^http://127\\.0\\.0\\.1:'+port+'/\\?code=GM-[A-F0-9]+#invite=[a-f0-9]{64}$')).innerText();assert.ok(link.startsWith(url+'/?code='));
 // Missing invitation must be rejected even on a network that permits only polling.
  const guestLink=link.replace(url,guestOrigin);
  await guest.goto(guestLink.split('#')[0]);
  try{await guest.getByText('Connected to the server.',{exact:true}).waitFor({timeout:20000});}catch(e){console.error('Polling diagnostics:',JSON.stringify({pollingResponses,rejectedUpgrades,diagnostics,errors}));throw e;}
  await guest.getByLabel('Nickname').fill('Not invited');await guest.getByRole('button',{name:'Join session'}).click();await guest.getByText('Invitation invalid, expired or joining is closed.',{exact:true}).waitFor();assert.ok(pollingResponses>0,'Expected successful HTTP polling responses');
  await guest.waitForTimeout(500);assert.ok(rejectedUpgrades>0,'Expected a real rejected WebSocket upgrade');
 // Follow a real cross-site top-level link. localhost and 127.0.0.1
 // are distinct sites; the source is a synthetic page, not an external network.
 const source='http://localhost:'+port+'/external-invitation';
 await phone.route(source,r=>r.fulfill({contentType:'text/html',body:'<!doctype html><a href="'+link+'">Open invitation</a>'}));
 await phone.goto(source);
 await phone.getByRole('link',{name:'Open invitation'}).click();
 await phone.getByRole('heading',{name:'Join a session'}).waitFor();
  await phone.getByText('Connected to the server.',{exact:true}).waitFor();
  await phone.getByLabel('Nickname').fill('Blue Fox');
  faultUntil=Date.now()+15000;await studentContext.setOffline(true);
  await phone.waitForFunction(()=>navigator.onLine===false||document.body.textContent.includes('Connecting to the server…'));
  await phone.getByRole('button',{name:'Join session'}).click();
  await phone.getByText('Not connected yet. Check your internet connection, then try Join session again.',{exact:true}).waitFor();
  assert.ok(await phone.getByRole('button',{name:'Join session'}).isEnabled());
  await studentContext.setOffline(false);
  await phone.getByText('Connected to the server.',{exact:true}).waitFor();
 async function fitWidths(selector){for(const [width,height] of [[320,568],[375,667],[390,720],[393,852],[414,736],[430,932],[568,320],[667,375],[844,390],[932,430],[768,1024],[1024,768]]){await phone.setViewportSize({width,height});const m=await phone.evaluate(sel=>{const el=document.querySelector(sel),r=el.getBoundingClientRect();return {width:innerWidth,scroll:document.documentElement.scrollWidth,left:r.left,right:r.right,scale:visualViewport?.scale??1};},selector);assert.ok(m.scroll<=m.width+1&&m.left>=-1&&m.right<=m.width+1&&m.scale<=1.01,JSON.stringify(m));}await phone.setViewportSize({width:390,height:720});}
 await fitWidths('.gm-join-card');await phone.setViewportSize({width:320,height:300});await phone.getByLabel('Nickname').focus();await phone.getByLabel('Nickname').scrollIntoViewIfNeeded();assert.ok(await phone.getByLabel('Nickname').isVisible());await phone.setViewportSize({width:390,height:720});assert.ok(await phone.getByLabel('Nickname').evaluate(e=>parseFloat(getComputedStyle(e).fontSize)>=16));await phone.getByRole('button',{name:'Join session'}).scrollIntoViewIfNeeded();await phone.getByLabel('Nickname').fill('Blue Fox');await phone.getByLabel(/Remember my participation/).check();await phone.getByRole('button',{name:'Join session'}).click();
 await host.getByText('Participants Joined (1)',{exact:true}).waitFor();await phone.locator('.gm-participant-content').waitFor();await fitWidths('.gm-participant-content');await host.getByRole('button',{name:'Close QR code'}).click();await host.getByRole('button',{name:'Start session'}).click();
 await phone.getByRole('heading',{name:'Pilot introduction'}).waitFor();
 // The audience Q&A must preserve an unsent draft during a network failure.
 await phone.getByRole('button',{name:'Audience Q&A',exact:true}).click();
 const qa=phone.getByPlaceholder('Ask a technical doubt or question to the class...');await qa.fill('Synthetic question during outage');
 faultUntil=Date.now()+15000;await studentContext.setOffline(true);await phone.waitForFunction(()=>navigator.onLine===false);
 await phone.getByRole('button',{name:'Ask',exact:true}).click();
 await phone.getByText('Not connected. Your question is preserved; reconnect and try again.',{exact:true}).waitFor();assert.equal(await qa.inputValue(),'Synthetic question during outage');
 await studentContext.setOffline(false);await phone.waitForFunction(()=>navigator.onLine===true);await phone.getByText('Connected',{exact:true}).waitFor();
 await phone.getByRole('button',{name:'Ask',exact:true}).click();await phone.getByText('Synthetic question during outage',{exact:true}).waitFor();assert.equal(await qa.inputValue(),'');
 await phone.getByRole('button',{name:'Close audience questions'}).click();
 async function phoneFit(){const m=await phone.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,header:document.querySelector('.gm-mobile-header').getBoundingClientRect().height,body:document.querySelector('.gm-participant-content').getBoundingClientRect().width}));assert.ok(m.scroll<=m.width+1,JSON.stringify(m));assert.ok(m.header<=56,JSON.stringify(m));assert.ok(m.body>=m.width-2,JSON.stringify(m));}await phoneFit();await fitWidths('.gm-participant-content');await phone.setViewportSize({width:320,height:640});await phoneFit();await phone.setViewportSize({width:390,height:720});
 await host.getByRole('button',{name:'Full screen',exact:true}).click();await host.locator('.gm-live-fullscreen').waitFor();const bounds=await host.locator('.gm-slide-viewport').evaluate(e=>({w:e.clientWidth,h:e.clientHeight,vw:innerWidth,vh:innerHeight}));assert.ok(bounds.w>=bounds.vw-2&&bounds.h>=bounds.vh-2,JSON.stringify(bounds));await host.mouse.move(500,300);await host.waitForFunction(()=>getComputedStyle(document.querySelector('.gm-live-toolbar')).opacity==='0');await host.mouse.move(510,310);await host.waitForFunction(()=>getComputedStyle(document.querySelector('.gm-live-toolbar')).opacity==='1');await host.getByRole('button',{name:'Exit full screen',exact:true}).click();
 // The same private link will be used later; a bare code remains insufficient.
 await guest.getByLabel('Nickname').fill('Late guest');await guest.getByRole('button',{name:'Join session'}).click();await guest.getByText('Invitation invalid, expired or joining is closed.',{exact:true}).waitFor();
 await host.getByRole('button',{name:'Next Question',exact:true}).click();await phone.getByRole('heading',{name:'Pilot question'}).waitFor();await phoneFit();await fitWidths('.gm-participant-content');await phone.getByRole('button',{name:/Correct/}).click();await phone.getByText('Answer submitted',{exact:false}).waitFor();await host.getByRole('button',{name:'Reveal Answer'}).click();
 let strip=phone.getByRole('button',{name:'Open personal scorecard'});await strip.getByText('1 point',{exact:true}).waitFor();await fitWidths('.gm-participant-content');await phone.reload();await strip.getByText('1 point',{exact:true}).waitFor();await strip.getByText('Blue Fox',{exact:true}).waitFor();await strip.getByText('Rank 1/1',{exact:true}).waitFor();
 // A new tab never silently inherits the active role. Opted-in recovery is explicit.
 const another=await studentContext.newPage();await another.goto(link.split('#')[0]);await another.getByRole('heading',{name:'Join a session'}).waitFor();await another.getByRole('button',{name:'Resume saved participation'}).waitFor();assert.equal(await another.getByRole('button',{name:'Open personal scorecard'}).count(),0);
 await phone.close();phone=another;capture(phone,'phone');await phone.getByRole('button',{name:'Resume saved participation'}).click();strip=phone.getByRole('button',{name:'Open personal scorecard'});await strip.getByText('1 point',{exact:true}).waitFor();await strip.getByText('Blue Fox',{exact:true}).waitFor();await strip.getByText('Rank 1/1',{exact:true}).waitFor();
 // Network outage during slide transition: block polling and interrupt the active connection.
 faultUntil=Date.now()+15000;await studentContext.setOffline(true);
 await host.getByRole('button',{name:'Next Question',exact:true}).click();
 await host.getByRole('heading',{name:'Skip without reveal'}).waitFor();
 await delay(800);
 await studentContext.setOffline(false);
 await phone.getByRole('heading',{name:'Skip without reveal'}).waitFor();await strip.getByText('1 point',{exact:true}).waitFor();await phone.getByRole('button',{name:/Correct/}).click();await phone.getByText('Answer submitted',{exact:false}).waitFor();assert.equal(await phone.locator('.gm-submitted-note').evaluate(e=>getComputedStyle(e).color),'rgb(22, 76, 80)');await phoneFit();await phone.setViewportSize({width:320,height:640});await phoneFit();await phone.setViewportSize({width:390,height:720});
 await host.getByRole('button',{name:'Next Question',exact:true}).click();await phone.getByRole('heading',{name:'Pilot ending'}).waitFor();await strip.getByText('2 points',{exact:true}).waitFor();
 // Join with the original QR invitation while the presenter is still running.
 await guest.goto(guestLink);await guest.getByText('Private invitation received.',{exact:true}).waitFor();
 await guest.getByLabel('Nickname').fill('Late guest');await guest.getByRole('button',{name:'Join session',exact:true}).click();
 await guest.getByRole('heading',{name:'Pilot ending'}).waitFor();
 await guest.getByRole('button',{name:'Open personal scorecard'}).getByText('0 points',{exact:true}).waitFor();
 // Revisiting a missed quiz cannot grant retroactive credit.
 await host.getByRole('button',{name:'Previous',exact:true}).click();
 await guest.getByText('This activity took place before you joined. No points can be earned for it. You can participate in the next available activity.',{exact:true}).waitFor();
 assert.equal(await guest.getByRole('button',{name:/Correct/}).count(),0);
 await host.getByRole('button',{name:'Next Question',exact:true}).click();
 await guest.getByRole('heading',{name:'Pilot ending'}).waitFor();
 // Grade the fixed atlas in a real protected live session through the polling-only, bandwidth-limited proxy.
 await guest.route('**/atlas/brain.glb',r=>r.abort('failed'));
 await phone.route('**/atlas/brain.glb',r=>r.abort('failed'));
 await host.getByRole('button',{name:'Next Question',exact:true}).click();
 await guest.getByRole('heading',{name:'Locate the anterior pituitary'}).waitFor();
 await guest.setViewportSize({width:320,height:640});
 await guest.getByRole('button',{name:'Use lightweight 2D anatomical map',exact:true}).click();
 const map=guest.getByRole('img',{name:'Interactive fixed anatomical atlas projection'});await map.waitFor({timeout:30000});await guest.getByText('Loading 2D anatomical map…',{exact:true}).waitFor({state:'hidden',timeout:30000});
 const {sample}=await import('./scripts/projection-test-helper.mjs');const pick=sample('detail',10);await map.scrollIntoViewIfNeeded();const bounds2=await map.boundingBox();assert.ok(bounds2&&bounds2.width>100);await map.click({position:{x:pick.x*bounds2.width,y:pick.y*bounds2.height}});
 await guest.getByRole('button',{name:'Check location',exact:true}).click();await guest.getByText('Correct location',{exact:true}).waitFor();
 assert.ok(flatBytes>500000&&flatTransferMs>=8000,JSON.stringify({flatBytes,flatTransferMs}));
 assert.ok(await guest.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 await host.getByRole('button',{name:'Reveal locations',exact:true}).click();
 await guest.getByRole('button',{name:'Open personal scorecard'}).getByText('1 point',{exact:true}).waitFor();await strip.getByText('2 points',{exact:true}).waitFor();
 console.log('Live fixed atlas transfer and score:',JSON.stringify({flatBytes,flatTransferMs}));
 await host.getByRole('button',{name:'Finish Quiz & Results',exact:true}).click();
 const finalHeading=host.getByRole('heading',{name:/Final Results & Performance Analytics/});await finalHeading.waitFor();assert.equal(await finalHeading.evaluate(e=>getComputedStyle(e).color),'rgb(3, 33, 56)');await host.getByText('Gut & Mind • Session',{exact:false}).waitFor();assert.equal(await host.getByText('Digi Warriors',{exact:false}).count(),0);
 const phoneHeading=phone.getByRole('heading',{level:1}).last();await phone.getByText('Personal session results',{exact:true}).waitFor();assert.equal(await phoneHeading.evaluate(e=>getComputedStyle(e).color),'rgb(0, 99, 166)');await phone.getByText('Gut & Mind - Performance Summary',{exact:true}).waitFor();await fitWidths('.gm-participant-content');
 await host.getByRole('button',{name:'Class Accuracy Curve'}).click();await host.getByRole('heading',{name:'Question-by-Question Class Accuracy'}).waitFor();await host.getByRole('button',{name:'Category Performance Analysis'}).click();await host.getByRole('heading',{name:'Performance by Technical Category'}).waitFor();
 host.once('dialog',d=>d.accept());await host.getByRole('button',{name:'Close session & start new',exact:true}).click();
 await host.getByRole('heading',{name:'My presentations'}).waitFor();
 await phone.getByText('The presenter closed this session. Open a new invitation to join again.',{exact:true}).waitFor();assert.equal(await phone.getByRole('button',{name:'Resume saved participation'}).count(),0);
 if(errors.length)console.error('Unexpected browser diagnostics:',JSON.stringify({errors:errors.map(e=>({...e,message:e.message.replace(/sid=[^&\s]+/g,'sid=[redacted]')})),pollingResponses,rejectedUpgrades,diagnostics:diagnostics.slice(-30)}));
 assert.deepEqual(errors,[]);
 console.log('Expected fault-injection network diagnostics:',JSON.stringify(networkDiagnostics));
 console.log('Verified actual browser invitation, presenter auth, start lock, score and reconnect.');
});
