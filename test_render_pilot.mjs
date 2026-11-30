// Synthetic production-configured server on ephemeral CI runner. No Render deployment or real data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {request,createServer as createHttpServer} from 'node:http';
import {io} from 'socket.io-client';
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function freePort(){const s=createServer();s.listen(0,'127.0.0.1');await once(s,'listening');const p=s.address().port;await new Promise(r=>s.close(r));return p;}
const origin='https://synthetic-pilot.onrender.com',host=new URL(origin).host,secret=randomBytes(32).toString('hex');
test('production pilot fails closed and only admits authenticated sessions behind canonical HTTPS origin',{timeout:45000},async t=>{
 const port=await freePort(),url='http://127.0.0.1:'+port,headers={Host:host,Origin:origin,'X-Forwarded-Proto':'https'};
 const env={...process.env,NODE_ENV:'production',RENDER:'true',RENDER_EXTERNAL_URL:origin,PORT:String(port),GM_PRESENTER_SECRET:secret,GM_PILOT_ENABLED:'1'};
 delete env.GM_PILOT_TEST;
 for(const patch of [{GM_PILOT_ENABLED:''},{GM_PRESENTER_SECRET:''},{RENDER_EXTERNAL_URL:'http://synthetic-pilot.onrender.com'}]){
  const failed=spawn(process.execPath,['server/index.js'],{env:{...env,...patch},stdio:'ignore'});t.after(()=>failed.kill());const [code]=await once(failed,'exit');assert.notEqual(code,0);
 }
 const server=spawn(process.execPath,['server/index.js'],{env,stdio:['ignore','pipe','pipe']});t.after(()=>server.kill());let output='';server.stderr.on('data',d=>output=(output+d).slice(-2000));
 function http(path,h=headers,method='GET'){return new Promise((resolve,reject)=>{const req=request(url+path,{headers:h,method,timeout:1000},res=>{let body='';res.on('data',d=>body+=d);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body}));});req.on('timeout',()=>req.destroy(Error('timeout')));req.on('error',reject);req.end();});}
 let ready=false;for(let i=0;i<80;i++){try{if((await http('/healthz',{Host:host})).status===200){ready=true;break;}}catch{}if(server.exitCode!==null)break;await delay(100);}assert.ok(ready,output);
 assert.equal((await http('/healthz',{Host:host})).body,'ok');
 assert.equal((await http('/api/info',{Host:host})).status,403);
 assert.equal((await http('/api/info',{...headers,Origin:'https://evil.invalid'})).status,403);
 assert.equal((await http('/api/info',{...headers,Host:'evil.invalid'})).status,403);
 const info=await http('/api/info');assert.equal(info.status,200);assert.equal(JSON.parse(info.body).joinUrl,origin);assert.ok(info.headers['strict-transport-security']);assert.equal(info.headers['cache-control'],'no-store');
 assert.equal((await http('/api/reset',headers,'POST')).status,403);assert.equal((await http('/api/students')).status,403);assert.equal((await http('/api/questions')).status,403);
 assert.equal((await http('/')).status,200);
 const nav={Host:host,'X-Forwarded-Proto':'https','Sec-Fetch-Site':'cross-site','Sec-Fetch-Mode':'navigate','Sec-Fetch-Dest':'document'};
 const entry=await http('/?code=GM-SYNTHETIC',nav);assert.equal(entry.status,200);assert.match(entry.headers['content-type'],/text\/html/);assert.match(entry.body,/<html/i);
 assert.equal((await http('/api/info',nav)).status,403);
 assert.equal((await http('/socket.io/?EIO=4&transport=polling',nav)).status,403);
 assert.equal((await http('/',{...nav,'Sec-Fetch-Dest':'iframe'})).status,403);
 assert.equal((await http('/',{...nav,Origin:'https://evil.invalid'})).status,403);
 assert.equal((await http('/',{...nav,'X-Forwarded-Proto':'http'})).status,403);
 assert.equal((await http('/',nav,'POST')).status,403);
 // A real HTTP forwarding proxy sets the canonical Host and TLS forwarding headers.
 // Node's polling XHR implementation may restrict synthetic Host headers.
 const proxy=createHttpServer((req,res)=>{const upstream=request(url+req.url,{method:req.method,headers:{...req.headers,...headers}},r=>{res.writeHead(r.statusCode,r.headers);r.pipe(res);});upstream.on('error',()=>{if(!res.headersSent)res.writeHead(502);res.end();});req.pipe(upstream);});
 proxy.listen(0,'127.0.0.1');await once(proxy,'listening');const pollingUrl='http://127.0.0.1:'+proxy.address().port;t.after(()=>{proxy.closeAllConnections();proxy.close();});
 const sockets=[];t.after(()=>sockets.forEach(s=>s.disconnect()));
 async function connect(extra=headers,expected='connect',transports=['websocket']){const target=transports[0]==='polling'?pollingUrl:url;const s=io(target,{forceNew:true,reconnection:false,autoConnect:false,transports,extraHeaders:extra,timeout:5000});sockets.push(s);await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('No '+expected+' using '+transports.join(','))),7000);s.once(expected,()=>{clearTimeout(timer);resolve();});if(expected==='connect')s.once('connect_error',e=>{clearTimeout(timer);reject(Error(transports.join(',')+': '+e.message+' '+String(e.description||'')));});s.connect();});if(expected==='connect')assert.equal(s.io.engine.transport.name,transports[0]);return s;}
 await connect({...headers,Origin:'https://evil.invalid'},'connect_error');await connect({...headers,'X-Forwarded-Proto':'http'},'connect_error');
 const presenter=await connect(),guest=await connect(),phones=await Promise.all(Array.from({length:30},(_,i)=>connect(headers,'connect',i%2===0?['polling']:['websocket'])));
 const ack=(s,event,data)=>s.timeout(8000).emitWithAck(event,data);
 const qs=[{id:1,type:'mcq',question:'Synthetic question',options:['Wrong','Right'],correctAnswer:1,timerSeconds:0,scoringMode:'simple'},{id:2,type:'mcq',question:'Second synthetic question',options:['Wrong','Right'],correctAnswer:1,timerSeconds:0,scoringMode:'simple'},{id:3,type:'text',question:'End',body:'Thank you.',options:[],correctAnswer:null,scoringMode:'simple'}];
 assert.equal((await ack(guest,'create_session',{customQuestions:qs,presenterSecret:'wrong'})).success,false);
 const created=await ack(presenter,'create_session',{customQuestions:qs,presenterSecret:secret,timerDuration:0});assert.ok(created.success,created.error);assert.equal(created.joinUrl,origin);
 const {sessionCode,inviteToken}=created;assert.equal((await ack(guest,'join_session',{sessionCode,nickname:'Guest'})).success,false);
 // Lose the first join acknowledgement, then reconnect from an independent transport.
 const attempt=randomBytes(32).toString('hex');
 const createdSeat=once(presenter,'participants_updated');
 phones[0].emit('join_session',{sessionCode,nickname:'Tester 0',inviteToken,joinAttemptToken:attempt});
 const [roster]=await createdSeat;assert.equal(roster.count,1);const originalId=roster.participants[0].id;
 phones[0].disconnect();phones[0]=await connect();
 assert.equal((await ack(guest,'join_session',{sessionCode,nickname:'Tester 0',joinAttemptToken:attempt})).success,false);
 const recovered=await ack(phones[0],'join_session',{sessionCode,nickname:'Tester 0',inviteToken,joinAttemptToken:attempt});assert.ok(recovered.success&&recovered.resumed);assert.equal(recovered.participant.id,originalId);
 const joined=[recovered,...await Promise.all(phones.slice(1).map((s,i)=>ack(s,'join_session',{sessionCode,nickname:'Tester '+(i+1),inviteToken})))];assert.ok(joined.every(r=>r.success));assert.equal(new Set(joined.map(r=>r.participant.id)).size,30);
 assert.equal((await ack(presenter,'get_session_state',{sessionCode})).participantsCount,30);
 assert.ok(joined.every(r=>!('inviteToken'in r)&&!('trainerToken'in r)&&!JSON.stringify(r.participants).includes(attempt)));assert.equal((await ack(guest,'get_session_state',{sessionCode})).success,false);
 const started=once(phones[0],'participant_question');presenter.emit('start_quiz',{sessionCode});const [q]=await started;assert.equal(q.correctAnswer,undefined);
 const submissions=await Promise.all(phones.map(s=>ack(s,'submit_answer',{sessionCode,questionIndex:0,selectedOption:1})));assert.ok(submissions.every(r=>r.success));
 const revealed=once(phones[0],'answer_revealed');presenter.emit('reveal_answer',{sessionCode});await revealed;
 const state=await ack(phones[0],'get_session_state',{sessionCode});assert.equal(state.participant.score,1);assert.equal(state.scorecard[0].points,1);assert.equal(state.inviteToken,undefined);
 assert.equal((await ack(guest,'join_session',{sessionCode,inviteToken,nickname:'Late guest'})).error,'Session is full.');
 // The exact earlier attempt can recover an existing seat even after admission closed.
 phones[0].disconnect();phones[0]=await connect(headers,'connect',['polling']);const again=await ack(phones[0],'join_session',{sessionCode,inviteToken,joinAttemptToken:attempt,nickname:'Tester 0'});assert.ok(again.success&&again.resumed);assert.equal(again.participant.id,originalId);assert.equal(again.participant.score,1);
 assert.ok(!(await ack(guest,'join_session',{sessionCode,inviteToken,joinAttemptToken:randomBytes(32).toString('hex'),nickname:'Tester 0'})).success);
 const arrived=once(phones[0],'participant_question');presenter.emit('next_question',{sessionCode,advance:true});await arrived;assert.ok((await Promise.all(phones.map(s=>ack(s,'submit_answer',{sessionCode,questionIndex:1,selectedOption:1})))).every(r=>r.success));let accidentalReveal=0;phones[0].on('answer_revealed',()=>accidentalReveal++);const next=once(phones[0],'participant_question');presenter.emit('next_question',{sessionCode,advance:true});const [end]=await next;assert.equal(end.index,2);assert.equal(accidentalReveal,0);assert.equal((await ack(phones[0],'get_session_state',{sessionCode})).participant.score,2);
 // Occupy both session slots. An unauthorized close cannot free either slot.
 const secondHost=await connect(),thirdHost=await connect();
 const second=await ack(secondHost,'create_session',{customQuestions:qs,presenterSecret:secret});assert.ok(second.success);
 const secondCode=second.sessionCode,secondInvite=second.inviteToken,secondToken=second.trainerToken;
 const late=await connect(),lateOther=await connect(),afterReveal=await connect(),first=await connect();
 assert.ok((await ack(first,'join_session',{sessionCode:secondCode,inviteToken:secondInvite,nickname:'First'})).success);
 secondHost.emit('start_quiz',{sessionCode:secondCode});
 assert.equal((await ack(secondHost,'get_session_state',{sessionCode:secondCode})).status,'running');
 assert.ok((await ack(first,'submit_answer',{sessionCode:secondCode,questionIndex:0,selectedOption:1})).success);
 secondHost.emit('next_question',{sessionCode:secondCode,advance:true});
 assert.equal((await ack(secondHost,'get_session_state',{sessionCode:secondCode})).currentQuestionIndex,1);
 assert.equal((await ack(late,'join_session',{sessionCode:secondCode,nickname:'No invite'})).success,false);
 const lateJoin=await ack(late,'join_session',{sessionCode:secondCode,inviteToken:secondInvite,nickname:'Late participant'});assert.ok(lateJoin.success);assert.equal(lateJoin.sessionStatus,'running');assert.equal(lateJoin.participant.score,0);assert.equal(lateJoin.currentQuestionIndex,1);assert.deepEqual(lateJoin.missedSlides,[0]);assert.equal(lateJoin.currentQuestion.correctAnswer,undefined);assert.deepEqual(lateJoin.scorecard,[]);
 secondHost.emit('pause_quiz',{sessionCode:secondCode});assert.equal((await ack(secondHost,'get_session_state',{sessionCode:secondCode})).status,'paused');
 const pausedJoin=await ack(lateOther,'join_session',{sessionCode:secondCode,inviteToken:secondInvite,nickname:'Paused arrival'});assert.ok(pausedJoin.success);assert.equal(pausedJoin.sessionStatus,'paused');assert.deepEqual(pausedJoin.missedSlides,[0]);
 assert.equal((await ack(lateOther,'submit_answer',{sessionCode:secondCode,questionIndex:1,selectedOption:1})).success,false);
 secondHost.emit('resume_quiz',{sessionCode:secondCode});assert.equal((await ack(secondHost,'get_session_state',{sessionCode:secondCode})).status,'running');
 secondHost.emit('jump_to_question',{sessionCode:secondCode,questionIndex:0});assert.equal((await ack(secondHost,'get_session_state',{sessionCode:secondCode})).currentQuestionIndex,0);
 assert.equal((await ack(late,'submit_answer',{sessionCode:secondCode,questionIndex:0,selectedOption:1})).success,false);
 assert.equal((await ack(lateOther,'submit_answer',{sessionCode:secondCode,questionIndex:0,selectedOption:1})).success,false);
 const prior=(await ack(secondHost,'get_session_state',{sessionCode:secondCode})).analytics.questionAnalytics[0];assert.equal(prior.totalParticipants,1);assert.equal(prior.correctCount,1);assert.equal(prior.accuracyPct,100);assert.equal((await ack(secondHost,'get_session_state',{sessionCode:secondCode})).liveAnswerCount.totalParticipants,1);
 secondHost.emit('jump_to_question',{sessionCode:secondCode,questionIndex:1});assert.equal((await ack(secondHost,'get_session_state',{sessionCode:secondCode})).currentQuestionIndex,1);
 assert.ok((await ack(late,'submit_answer',{sessionCode:secondCode,questionIndex:1,selectedOption:1})).success);
 secondHost.emit('reveal_answer',{sessionCode:secondCode});assert.equal((await ack(secondHost,'get_session_state',{sessionCode:secondCode})).questionState,'revealed');
 const revealedJoin=await ack(afterReveal,'join_session',{sessionCode:secondCode,inviteToken:secondInvite,nickname:'After reveal'});assert.ok(revealedJoin.success);assert.equal(revealedJoin.questionState,'revealed');assert.equal(revealedJoin.revealData.correctAnswer,1);assert.deepEqual(revealedJoin.missedSlides,[0,1]);assert.equal(revealedJoin.participant.score,0);
 const lateState=await ack(late,'get_session_state',{sessionCode:secondCode});assert.equal(lateState.participant.score,1);assert.deepEqual(lateState.missedSlides,[0]);assert.equal(lateState.scorecard.length,1);
 assert.equal((await ack(first,'get_session_state',{sessionCode:secondCode})).participant.score,1);
 secondHost.emit('jump_to_question',{sessionCode:secondCode,questionIndex:1});assert.equal((await ack(secondHost,'get_session_state',{sessionCode:secondCode})).questionState,'active');
 assert.equal((await ack(afterReveal,'submit_answer',{sessionCode:secondCode,questionIndex:1,selectedOption:1})).success,false);
 secondHost.emit('restart_quiz',{sessionCode:secondCode});assert.equal((await ack(secondHost,'get_session_state',{sessionCode:secondCode})).status,'ready');assert.deepEqual((await ack(late,'get_session_state',{sessionCode:secondCode})).missedSlides,[]);
 assert.equal((await ack(thirdHost,'create_session',{customQuestions:qs,presenterSecret:secret})).success,false);
 assert.equal((await ack(phones[0],'close_session',{sessionCode,trainerToken:created.trainerToken})).success,false);
 assert.equal((await ack(guest,'close_session',{sessionCode})).success,false);
 assert.equal((await ack(secondHost,'close_session',{sessionCode,trainerToken:second.trainerToken})).success,false);
 assert.equal((await ack(presenter,'close_session',{sessionCode,trainerToken:'wrong'})).success,false);
 assert.equal((await ack(presenter,'get_session_state',{sessionCode})).success,true);
 const closedNotice=once(phones[0],'sessions_cleared');
 assert.equal((await ack(presenter,'close_session',{sessionCode,trainerToken:created.trainerToken})).success,true);
 const [notice]=await closedNotice;assert.equal(notice.reason,'closed');assert.equal(notice.sessionCode,sessionCode);
 assert.equal((await ack(phones[0],'get_session_state',{sessionCode,participantToken:again.participantToken})).success,false);
 assert.equal((await ack(guest,'join_session',{sessionCode,inviteToken,nickname:'Old link'})).success,false);
 assert.equal((await ack(secondHost,'get_session_state',{sessionCode:second.sessionCode})).success,true);
 const third=await ack(thirdHost,'create_session',{customQuestions:qs,presenterSecret:secret});assert.ok(third.success);
 // The original presenter can reuse the same socket after closure.
 assert.equal((await ack(thirdHost,'close_session',{sessionCode:third.sessionCode,trainerToken:third.trainerToken})).success,true);
 const fourth=await ack(presenter,'create_session',{customQuestions:qs,presenterSecret:secret});assert.ok(fourth.success);
 console.log('Verified mixed connections, interrupted join recovery, secure closure, isolation and released session slots.');
});
