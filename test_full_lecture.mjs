// Full-length lecture and restart test. CI uses ONLY synthetic images and questions.
// Optional GM_PRIVATE_DECK points to a local presentation on the presenter's own machine.
// Never print its titles, contents, credentials, or responses.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {randomBytes,createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {deflateSync} from 'node:zlib';
import {io} from 'socket.io-client';
import {readBackup,launchProblem} from './src/presentations.js';
import {defaultPairs} from './src/spatialActivities.js';
import {brainTemplate} from './src/anatomyActivities.js';
import {researchTemplate} from './src/researchActivities.js';
import {safeTextImages} from './src/activities.js';
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const N=30;
function crc(buf){let c=0xffffffff;for(const byte of buf){c^=byte;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;}
function chunk(type,data){const body=Buffer.concat([Buffer.from(type),data]),len=Buffer.alloc(4),sum=Buffer.alloc(4);len.writeUInt32BE(data.length);sum.writeUInt32BE(crc(body));return Buffer.concat([len,body,sum]);}
function image(){const w=240,h=180,header=Buffer.alloc(13),raw=Buffer.alloc(h*(w*3+1)),noise=randomBytes(w*h*3);header.writeUInt32BE(w);header.writeUInt32BE(h,4);header[8]=8;header[9]=2;for(let y=0;y<h;y++)noise.copy(raw,y*(w*3+1)+1,y*w*3,(y+1)*w*3);return 'data:image/png;base64,'+Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]).toString('base64');}
function synthetic(){
 const media=image(),base={options:[],correctAnswer:null,timerSeconds:0,scoringMode:'simple'};
 const slides=Array.from({length:40},(_,i)=>({...base,type:'text',question:'Synthetic figure '+(i+1),body:'Synthetic slide, no lecture content.',revealMode:'all',textImages:[{media,alt:'Synthetic noise image',hideCaption:true}]}));
 const activity=[...Array.from({length:4},()=>({type:'sequence',question:'Synthetic sequence',options:['A','B'],correctAnswer:1,beforePreset:'crh',afterPreset:'acth'})),...Array.from({length:4},()=>researchTemplate('evidence')),...Array.from({length:3},()=>({type:'wordcloud',wordcloudMode:'open',question:'Synthetic response'})),...Array.from({length:2},()=>({type:'simulation',simKind:'recovery',simMode:'explore',question:'Synthetic exploration'})),...Array.from({length:2},()=>({type:'mcq',question:'Synthetic MCQ',options:['A','B'],correctAnswer:1})),brainTemplate(),{...brainTemplate(),question:'Locate the anterior pituitary',brainTargets:[10],brainPoints:1},...Array.from({length:2},()=>({type:'matching',question:'Synthetic matching',matchPairs:defaultPairs,matchPoints:1})),{type:'pointmap',question:'Synthetic map',mapGraded:false},{type:'curve',question:'Synthetic curve'}];
 // Interleave assets and activity types throughout the lecture.
 const q=[];for(let i=0;i<40;i++){q.push(slides[i]);if(i%2===0&&activity.length)q.push({...base,...activity.shift(),timerSeconds:0,scoringMode:'simple'});}for(const a of activity)q.push({...base,...a,timerSeconds:0,scoringMode:'simple'});
 return {questions:q.map((x,i)=>({...x,id:i+1})),settings:{timerDuration:0,speedBonus:false,showTopic:false}};
}
function waitEvent(s,name,predicate=()=>true){return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{s.off(name,on);reject(Error('Timeout: '+name));},20000);function on(d){if(!predicate(d))return;clearTimeout(timer);s.off(name,on);resolve(d);}s.on(name,on);});}
test('61-slide private lecture, 30 clients, all transitions and safe restart recovery',{timeout:240000},async t=>{
 const local=process.env.GM_PRIVATE_DECK;
 if(local&&(process.env.CI||process.env.GITHUB_ACTIONS))throw Error('Private lecture files are not allowed in CI.');
 const raw=local?await readFile(local):null,hash=raw?createHash('sha256').update(raw).digest('hex'):null;
 const content=raw?readBackup(JSON.parse(raw.toString('utf8'))).content:synthetic();
 const qs=content.questions,bytes=Buffer.byteLength(JSON.stringify(qs));
 assert.equal(qs.length,61,'Expected 61 slides');
 assert.ok(bytes>6500000&&bytes<8*1024*1024,'Lecture payload outside expected range');
 assert.equal(launchProblem(content),'','Presentation launch validation failed');
 const portServer=createServer();portServer.listen(0,'127.0.0.1');await once(portServer,'listening');const port=portServer.address().port;await new Promise(r=>portServer.close(r));
 const url='http://127.0.0.1:'+port,secret=randomBytes(32).toString('hex'),children=[],sockets=[];
 const env={...process.env,NODE_ENV:'test',PORT:String(port),GM_PILOT_TEST:'1',GM_PUBLIC_ORIGIN:url,GM_PRESENTER_SECRET:secret};
 delete env.RENDER;delete env.RENDER_EXTERNAL_URL;delete env.GM_PILOT_ENABLED;delete env.GM_PRIVATE_DECK;
 t.after(()=>{sockets.forEach(s=>s.disconnect());children.forEach(c=>c.kill());});
 async function start(){const c=spawn(process.execPath,['server/index.js'],{env,stdio:'ignore'});children.push(c);for(let i=0;i<100;i++){try{if((await fetch(url+'/api/info',{signal:AbortSignal.timeout(500)})).ok)return c;}catch{}if(c.exitCode!==null)break;await delay(100);}throw Error('Loopback test server did not start');}
 let child=await start();
 async function connect(i){const s=io(url,{forceNew:true,reconnection:false,autoConnect:false,transports:[i%2?'websocket':'polling'],timeout:10000});sockets.push(s);const ready=waitEvent(s,'connect');s.connect();await ready;return s;}
 const ack=(s,event,data)=>s.timeout(20000).emitWithAck(event,data),host=await connect(1);
 const create=async(s)=>ack(s,'create_session',{trainerName:'Synthetic presenter',customQuestions:qs,presenterSecret:secret,timerDuration:content.settings.timerDuration,speedBonusEnabled:content.settings.speedBonus,showTopic:content.settings.showTopic});
 const begun=Date.now(),created=await create(host);assert.equal(created.success,true,'Full lecture was not accepted');
 const {sessionCode,inviteToken,trainerToken}=created;
 const phones=await Promise.all(Array.from({length:N},(_,i)=>connect(i)));
 const joined=await Promise.all(phones.map((s,i)=>ack(s,'join_session',{sessionCode,inviteToken,nickname:'Synthetic participant '+(i+1)})));assert.ok(joined.every(r=>r.success));assert.equal(new Set(joined.map(r=>r.participant.id)).size,N);
 const creationMs=Date.now()-begun;let delivered=0;const startMs=Date.now();let scored=false;
 for(let i=0;i<qs.length;i++){
  const arrivals=phones.map(s=>waitEvent(s,'participant_question',q=>q.index===i));
  host.emit(i===0?'start_quiz':'next_question',{sessionCode,advance:true});
  const received=await Promise.all(arrivals);
  for(const q of received){assert.equal(q.index,i);assert.equal(q.total,qs.length);assert.equal(q.id,qs[i].id);assert.equal(q.type,qs[i].type);assert.equal(q.correctAnswer,undefined);assert.equal(q.brainTargets,undefined);assert.equal(q.sourceNotes,undefined);if(q.type==='text'){const expected=safeTextImages(qs[i].textImages);assert.equal(q.textImages?.length||0,expected.length);for(let j=0;j<expected.length;j++)assert.equal(q.textImages[j].media===expected[j].media,true,'Image payload mismatch');}}
  delivered+=received.length;
  // Verify a real score, without exposing lecture content or answer choices.
  if(!scored&&qs[i].type==='mcq'){const result=await ack(phones[0],'submit_answer',{sessionCode,questionIndex:i,selectedOption:qs[i].correctAnswer});assert.equal(result.success,true);const revealed=waitEvent(phones[0],'answer_revealed',r=>r.questionIndex===i);host.emit('reveal_answer',{sessionCode});await revealed;const state=await ack(phones[0],'get_session_state',{sessionCode});assert.ok(state.participant.score>0);scored=true;}
 }
 assert.ok(scored);assert.equal(delivered,61*N);
 const final=waitEvent(phones[0],'quiz_finished');host.emit('next_question',{sessionCode,advance:true});await final;
 const state=await ack(phones[0],'get_session_state',{sessionCode});assert.equal(state.status,'finished');assert.ok(state.participant.score>0);
 console.log('Full lecture verification:',JSON.stringify({privateLocal:Boolean(local),slides:qs.length,bytes,participants:N,delivered,creationAndJoiningMs:creationMs,allTransitionsMs:Date.now()-startMs}));
 // Force process termination. The privacy policy requires responses to remain in memory.
 const exited=once(child,'exit');child.kill();await exited;sockets.forEach(s=>s.disconnect());child=await start();
 const newHost=await connect(1),newPhone=await connect(0);
 assert.equal((await ack(newHost,'get_session_state',{sessionCode,trainerToken})).error,'Session not active');
 assert.equal((await ack(newPhone,'get_session_state',{sessionCode,participantToken:joined[0].participantToken})).error,'Session not active');
 assert.equal((await ack(newPhone,'join_session',{sessionCode,inviteToken,nickname:'Old invitation'})).success,false);
 const fresh=await create(newHost);assert.equal(fresh.success,true);assert.notEqual(fresh.sessionCode,sessionCode);
 const freshJoin=await ack(newPhone,'join_session',{sessionCode:fresh.sessionCode,inviteToken:fresh.inviteToken,nickname:'New participant'});assert.equal(freshJoin.success,true);assert.equal(freshJoin.participant.score,0);
 if(local)assert.equal(createHash('sha256').update(await readFile(local)).digest('hex'),hash,'Original file changed');
 console.log('Restart verification: stale invitations and credentials rejected, fresh session works; previous in-memory responses are intentionally not recovered.');
});
