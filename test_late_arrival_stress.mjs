// Synthetic, loopback-only stress. No actual lecture or participant data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {io} from 'socket.io-client';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function wait(s,event,predicate=()=>true){return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{s.off(event,on);reject(Error('Timeout '+event));},15000);function on(d){if(!predicate(d))return;clearTimeout(timer);s.off(event,on);resolve(d);}s.on(event,on);});}
test('30 simultaneous seats with staggered late arrivals, slide races, duplicate attempts and immutable missed activity eligibility',{timeout:120000},async t=>{
 const listener=createServer();listener.listen(0,'127.0.0.1');await once(listener,'listening');const port=listener.address().port;await new Promise(r=>listener.close(r));
 const url='http://127.0.0.1:'+port,secret=randomBytes(32).toString('hex'),sockets=[];
 const server=spawn(process.execPath,['server/index.js'],{env:{...process.env,NODE_ENV:'test',PORT:String(port),GM_PILOT_TEST:'1',GM_PUBLIC_ORIGIN:url,GM_PRESENTER_SECRET:secret},stdio:'ignore'});t.after(()=>{sockets.forEach(s=>s.disconnect());server.kill();});
 let ready=false;for(let i=0;i<100;i++){try{if((await fetch(url+'/api/info',{signal:AbortSignal.timeout(500)})).ok){ready=true;break;}}catch{}await sleep(100);}assert.ok(ready);
 async function connect(i){const s=io(url,{forceNew:true,reconnection:false,autoConnect:false,transports:[i%2?'websocket':'polling'],timeout:10000});sockets.push(s);const ready=wait(s,'connect');s.connect();await ready;return s;}
 const ack=(s,event,data)=>s.timeout(15000).emitWithAck(event,data);
 const host=await connect(1);
 const qs=Array.from({length:12},(_,i)=>({id:i+1,type:'mcq',question:'Synthetic activity '+(i+1),options:['Wrong','Right'],correctAnswer:1,timerSeconds:0,scoringMode:'simple'}));
 const created=await ack(host,'create_session',{customQuestions:qs,presenterSecret:secret,timerDuration:0});assert.ok(created.success);
 const {sessionCode,inviteToken}=created;
 const clients=await Promise.all(Array.from({length:30},(_,i)=>connect(i)));
 const attempts=clients.map(()=>randomBytes(32).toString('hex')),records=new Map();
 function join(i,s=clients[i]){return ack(s,'join_session',{sessionCode,inviteToken,nickname:'Learner '+i,joinAttemptToken:attempts[i]});}
 async function accept(i,result){assert.ok(result.success,result.error);assert.equal(result.participant.score,0);assert.equal(result.currentQuestion?.correctAnswer,undefined);assert.equal(result.participant.phone,'');records.set(i,{id:result.participant.id,token:result.participantToken,missed:result.missedSlides,joined:result.currentQuestionIndex});}
 async function move(index){const arrived=wait(host,'trainer_question',q=>q.index===index);host.emit('jump_to_question',{sessionCode,questionIndex:index});await arrived;}
 async function score(i,index){const r=await ack(clients[i],'submit_answer',{sessionCode,questionIndex:index,selectedOption:1});assert.equal(r.success,true,JSON.stringify({i,index,error:r.error}));}
 async function reveal(index){const done=wait(host,'answer_revealed',q=>q.questionIndex===index);host.emit('reveal_answer',{sessionCode});await done;}
 for(const [i,r] of (await Promise.all(clients.slice(0,5).map((_,i)=>join(i)))).entries())await accept(i,r);
 const started=wait(host,'trainer_question',q=>q.index===0);host.emit('start_quiz',{sessionCode});await started;
 await Promise.all(Array.from({length:5},(_,i)=>score(i,0)));await reveal(0);
 // Five batches of concurrent joins deliberately race with authoritative navigation.
 for(let batch=0;batch<5;batch++){
  const index=batch+1;await move(index);
  const first=5+batch*5,indices=Array.from({length:5},(_,j)=>first+j);
  const joining=Promise.all(indices.map(i=>join(i)));
  const navigation=move(index+1);
  const results=await joining;await navigation;
  for(let j=0;j<indices.length;j++){const i=indices[j],r=results[j];await accept(i,r);assert.ok([index,index+1].includes(r.currentQuestionIndex));assert.ok(r.missedSlides.includes(0));assert.equal(r.missedSlides.includes(r.currentQuestionIndex),false);const snapshot=await ack(clients[i],'get_session_state',{sessionCode});assert.equal(snapshot.currentQuestionIndex,index+1);assert.deepEqual(snapshot.missedSlides,r.missedSlides);}
 }
 assert.equal(records.size,30);assert.equal(new Set([...records.values()].map(r=>r.id)).size,30);
 const extra=await connect(0);assert.equal((await ack(extra,'join_session',{sessionCode,inviteToken,nickname:'Overflow'})).error,'Session is full.');
 // Retry the same registration from a fresh transport; the original seat is recovered despite full capacity.
 for(const i of [5,14,24,29]){const original=records.get(i);clients[i].disconnect();clients[i]=await connect(i+1);const resumed=await join(i);assert.ok(resumed.success&&resumed.resumed);assert.equal(resumed.participant.id,original.id);assert.deepEqual(resumed.missedSlides,original.missed);}
 assert.equal((await ack(host,'get_session_state',{sessionCode})).participantsCount,30);
 // Backward navigation never turns missed activities into earnable points.
 await move(0);
 const forbidden=await Promise.all(clients.slice(5).map(s=>ack(s,'submit_answer',{sessionCode,questionIndex:0,selectedOption:1})));assert.ok(forbidden.every(r=>!r.success&&/before you joined/.test(r.error)));
 const old=(await ack(host,'get_session_state',{sessionCode}));assert.equal(old.liveAnswerCount.totalParticipants,5);assert.equal(old.analytics.questionAnalytics[0].accuracyPct,100);assert.equal(old.analytics.questionAnalytics[0].correctCount,5);
 // All 30 participants can answer a fresh activity, with no duplicate awards.
 await move(10);await Promise.all(clients.map((_,i)=>score(i,10)));
 const duplicates=await Promise.all(clients.map(s=>ack(s,'submit_answer',{sessionCode,questionIndex:10,selectedOption:1})));assert.ok(duplicates.every(r=>!r.success));await reveal(10);
 const states=await Promise.all(clients.map(s=>ack(s,'get_session_state',{sessionCode})));
 for(let i=0;i<30;i++){assert.equal(states[i].participant.score,i<5?2:1);assert.deepEqual(states[i].missedSlides,records.get(i).missed);}
 const stats=await ack(host,'get_session_state',{sessionCode});assert.equal(stats.liveAnswerCount.totalParticipants,30);assert.equal(stats.analytics.questionAnalytics[10].correctCount,30);assert.equal(stats.analytics.questionAnalytics[10].accuracyPct,100);
 // Repeated actual disconnections, changing transport and reconnecting by private token.
 let recovered=0;for(let round=0;round<3;round++){const indices=Array.from({length:10},(_,i)=>round*10+i);await Promise.all(indices.map(async i=>{clients[i].disconnect();clients[i]=await connect(i+round+1);const r=await ack(clients[i],'get_session_state',{sessionCode,participantToken:records.get(i).token});assert.ok(r.success);assert.equal(r.participant.id,records.get(i).id);assert.equal(r.participant.score,i<5?2:1);assert.deepEqual(r.missedSlides,records.get(i).missed);recovered++;}));}
 // Run a second isolated classroom concurrently; a private credential or code from one must not grant access to the other.
 const secondHost=await connect(1),secondStudent=await connect(0);const second=await ack(secondHost,'create_session',{customQuestions:qs,presenterSecret:secret,timerDuration:0});assert.ok(second.success);
 const secondJoin=await ack(secondStudent,'join_session',{sessionCode:second.sessionCode,inviteToken:second.inviteToken,nickname:'Other classroom'});assert.ok(secondJoin.success);
 assert.equal((await ack(extra,'join_session',{sessionCode:second.sessionCode,inviteToken,nickname:'Wrong invitation'})).success,false);
 assert.equal((await ack(clients[0],'get_session_state',{sessionCode:second.sessionCode,participantToken:secondJoin.participantToken})).success,false);
 const secondStarted=wait(secondHost,'trainer_question',q=>q.index===0);secondHost.emit('start_quiz',{sessionCode:second.sessionCode});await secondStarted;
 assert.ok((await ack(secondStudent,'submit_answer',{sessionCode:second.sessionCode,questionIndex:0,selectedOption:1})).success);
 // Accepted answers must survive direct navigation, even when further answers race it.
 await move(7);await Promise.all(Array.from({length:5},(_,i)=>score(i,7)));
 const racing=Promise.all(clients.slice(5).map(s=>ack(s,'submit_answer',{sessionCode,questionIndex:7,selectedOption:1})));
 await move(8);const outcome=await racing,accepted=5+outcome.filter(r=>r.success).length;
 const afterRace=await Promise.all(clients.map(s=>ack(s,'get_session_state',{sessionCode})));
 for(let i=0;i<30;i++){const won=i<5||outcome[i-5].success;assert.equal(afterRace[i].participant.score,(i<5?2:1)+(won?1:0));}
 const raceStats=await ack(host,'get_session_state',{sessionCode});assert.equal(raceStats.analytics.questionAnalytics[7].correctCount,accepted);
 const stale=await Promise.all(clients.map(s=>ack(s,'submit_answer',{sessionCode,questionIndex:7,selectedOption:1})));assert.ok(stale.every(r=>!r.success));
 // The second classroom's accepted answer must still be independent.
 const secondRevealed=wait(secondHost,'answer_revealed');secondHost.emit('reveal_answer',{sessionCode:second.sessionCode});await secondRevealed;
 const secondState=await ack(secondStudent,'get_session_state',{sessionCode:second.sessionCode});assert.equal(secondState.participant.score,1);assert.equal(secondState.currentQuestionIndex,0);assert.equal(secondState.participantsCount,1);
 console.log('Navigation/reconnection stress:',JSON.stringify({recovered,acceptedDuringRace:accepted,rejectedDuringRace:30-accepted,staleRejected:30,isolatedSessions:2}));
 await move(11);const finished=wait(host,'quiz_finished');host.emit('next_question',{sessionCode,advance:true});await finished;
 assert.equal((await ack(extra,'join_session',{sessionCode,inviteToken,nickname:'After finish'})).success,false);
 console.log('Concurrent arrival stress passed:',JSON.stringify({participants:30,lateArrivals:25,recoveredSeats:4,blockedRetroactiveSubmissions:25,blockedDuplicateSubmissions:30,firstActivityCorrect:5,finalActivityCorrect:30}));
});
