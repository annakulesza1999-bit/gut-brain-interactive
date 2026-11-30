// Synthetic loopback-only sustained load. No real lecture or personal data.
// Defaults to 120 seconds; longer local runs can use GM_SOAK_SECONDS=7200.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {io} from 'socket.io-client';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const duration=Number(process.env.GM_SOAK_SECONDS||120);
assert.ok(Number.isInteger(duration)&&duration>=120&&duration<=14400,'Duration must be 120–14400 seconds');
function wait(s,event,predicate=()=>true,timeout=15000){return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{s.off(event,on);reject(Error('Timeout '+event));},timeout);function on(d){if(!predicate(d))return;clearTimeout(timer);s.off(event,on);resolve(d);}s.on(event,on);});}
test('Sustained two-classroom load with timer, score, presenter recovery and repeated reconnects',{timeout:(duration+90)*1000},async t=>{
 const listener=createServer();listener.listen(0,'127.0.0.1');await once(listener,'listening');const port=listener.address().port;await new Promise(r=>listener.close(r));
 const url='http://127.0.0.1:'+port,secret=randomBytes(32).toString('hex'),sockets=[];
 const env={...process.env,NODE_ENV:'test',PORT:String(port),GM_PILOT_TEST:'1',GM_PUBLIC_ORIGIN:url,GM_PRESENTER_SECRET:secret};
 delete env.RENDER;delete env.RENDER_EXTERNAL_URL;delete env.GM_PILOT_ENABLED;
 const server=spawn(process.execPath,['server/index.js'],{env,stdio:'ignore'});t.after(()=>{sockets.forEach(s=>s.disconnect());server.kill();});
 let ready=false;for(let i=0;i<100;i++){try{if((await fetch(url+'/api/info',{signal:AbortSignal.timeout(500)})).ok){ready=true;break;}}catch{}await sleep(100);}assert.ok(ready);
 const ack=(s,event,data)=>s.timeout(15000).emitWithAck(event,data);
 async function connect(i){const s=io(url,{forceNew:true,reconnection:false,autoConnect:false,transports:[i%2?'websocket':'polling'],timeout:10000});sockets.push(s);const ready=wait(s,'connect');s.connect();await ready;return s;}
 const qs=Array.from({length:61},(_,i)=>({id:i+1,type:'mcq',question:'Synthetic activity '+(i+1),options:['Wrong','Right'],correctAnswer:1,timerSeconds:i===0?10:0,scoringMode:'simple'}));
 async function create(n){const host=await connect(1),r=await ack(host,'create_session',{customQuestions:qs,presenterSecret:secret,timerDuration:0});assert.ok(r.success);const {sessionCode,inviteToken,trainerToken}=r;const clients=await Promise.all(Array.from({length:30},(_,i)=>connect(i)));const people=await Promise.all(clients.map((s,i)=>ack(s,'join_session',{sessionCode,inviteToken,nickname:'Class '+n+' learner '+i})));assert.ok(people.every(p=>p.success));assert.equal(new Set(people.map(p=>p.participant.id)).size,30);return {host,sessionCode,trainerToken,clients,people,score:0,index:0};}
 const rooms=await Promise.all([create(1),create(2)]);
 assert.notEqual(rooms[0].sessionCode,rooms[1].sessionCode);
 const start=Date.now(),rss=[];let reconnected=0,transitions=0,submissions=0,checks=0;
 async function memory(){try{const s=await readFile('/proc/'+server.pid+'/status','utf8'),m=s.match(/^VmRSS:\s+(\d+) kB/m);if(m)rss.push(Number(m[1]));}catch{}}
 async function snapshot(room){const states=await Promise.all(room.clients.map(s=>ack(s,'get_session_state',{sessionCode:room.sessionCode})));for(let i=0;i<30;i++){const r=states[i];assert.ok(r.success,r.error);assert.equal(r.participant.id,room.people[i].participant.id);assert.equal(r.participant.score,room.score);assert.equal(r.currentQuestionIndex,room.index);assert.equal(r.participantsCount,30);assert.deepEqual(r.missedSlides,[]);checks++;}}
 async function answer(room){const r=await Promise.all(room.clients.map(s=>ack(s,'submit_answer',{sessionCode:room.sessionCode,questionIndex:room.index,selectedOption:1})));assert.ok(r.every(x=>x.success),JSON.stringify(r.filter(x=>!x.success)));submissions+=30;}
 async function startRoom(room){const {host,sessionCode}=room;const initial=wait(host,'trainer_question',q=>q.index===0);host.emit('start_quiz',{sessionCode});await initial;await answer(room);const paused=wait(host,'quiz_paused');host.emit('pause_quiz',{sessionCode});await paused;const a=await ack(host,'get_session_state',{sessionCode});assert.equal(a.status,'paused');assert.ok(a.timeRemaining>0);await sleep(2200);const b=await ack(host,'get_session_state',{sessionCode});assert.equal(b.timeRemaining,a.timeRemaining);const expired=wait(host,'answer_revealed',r=>r.questionIndex===0,20000);host.emit('resume_quiz',{sessionCode});await expired;room.score++;await snapshot(room);}
 await Promise.all(rooms.map(startRoom));await memory();
 const rounds=Math.min(48,Math.max(4,Math.floor(duration/30)));
 for(let round=0;round<rounds;round++){
  // Idle across real Engine.IO heartbeat intervals; use an absolute deadline
  // so setup/processing time cannot shorten the requested sustained interval.
  const due=start+Math.floor(duration*1000*(round+1)/rounds);
  await sleep(Math.max(0,due-Date.now()));
  await Promise.all(rooms.map(async(room,n)=>{
   const {sessionCode}=room;
   // Disconnect five real clients per classroom each round and use the opposite transport.
   const indices=Array.from({length:5},(_,i)=>(round*5+i)%30);
   await Promise.all(indices.map(async i=>{room.clients[i].disconnect();const s=await connect(i+round+1);room.clients[i]=s;const r=await ack(s,'get_session_state',{sessionCode,participantToken:room.people[i].participantToken});assert.ok(r.success);assert.equal(r.participant.id,room.people[i].participant.id);assert.equal(r.participant.score,room.score);assert.equal(r.currentQuestionIndex,room.index);reconnected++;}));
   if(round===1){room.host.disconnect();room.host=await connect(n);const r=await ack(room.host,'reconnect_trainer',{sessionCode,trainerToken:room.trainerToken});assert.ok(r.success);assert.equal(r.currentQuestionIndex,room.index);}
   room.index++;
   const arrived=wait(room.host,'trainer_question',q=>q.index===room.index);
   room.host.emit('jump_to_question',{sessionCode,questionIndex:room.index});await arrived;transitions++;
   await answer(room);
   const revealed=wait(room.host,'answer_revealed',q=>q.questionIndex===room.index);
   room.host.emit('reveal_answer',{sessionCode});await revealed;room.score++;
   await snapshot(room);
   const stats=await ack(room.host,'get_session_state',{sessionCode});assert.equal(stats.analytics.questionAnalytics[room.index].correctCount,30);
  }));await memory();
  assert.equal(server.exitCode,null,'Server unexpectedly exited');
 }
 assert.ok(Date.now()-start>=duration*1000);
 // Close each full classroom and verify slots are actually released.
 for(const room of rooms){const notice=wait(room.clients[0],'sessions_cleared');assert.ok((await ack(room.host,'close_session',{sessionCode:room.sessionCode,trainerToken:room.trainerToken})).success);assert.equal((await notice).reason,'closed');}
 console.log('Sustained classroom verification:',JSON.stringify({elapsedSeconds:Math.round((Date.now()-start)/1000),classrooms:2,participants:60,reconnected,transitions,submissions,identityAndScoreChecks:checks,rssKiB:rss}));
});
