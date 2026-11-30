import {isExploreSimulation} from '../src/simulations.js';
import {simpleScoring,simpleSession,scoreWithPolicy,sharedRanks,cleanNickname,scoringRule,participationPrediction} from '../src/scoring.js';
import {curveReference} from '../src/activities.js';
import {personalBrainFeedback} from '../src/anatomyActivities.js';
import {randomBytes} from 'node:crypto';
import {pilotConfig,equalSecret,allowedRequest,isExpired,rateAllowed,renderPilotConfig,renderRequestAllowed,entryNavigationAllowed,admissionOpen,missedAtJoin,eligibleForActivity} from './pilotPolicy.js';
import {launchProblem} from '../src/presentations.js';
import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import os from 'os';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { curveIdentity, normalizeCurve, publicActivity, safeMedia, timerSeconds, activityDuration, textLines, initialTextCount, reactionSummary } from '../src/activities.js';

import {normalizePoint,scoreMap,normalizeMatch,scoreMatch,matchKey,validPairs,validTarget} from '../src/spatialActivities.js';

import {SIM_KINDS,normalizeSimulation,simulationConfig} from '../src/simulations.js';

import {normalizeResearch,normalizeResearchResponse,scoreResearch,revealResearch,researchProblem} from '../src/researchActivities.js';

import {normalizeBrain,normalizeBrainHit,brainProblem,scoreBrain,brainReveal} from '../src/anatomyActivities.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Fail closed: production may only start as the explicitly enabled restricted Render pilot.
const pilot=process.env.NODE_ENV==='production'?renderPilotConfig():pilotConfig();
const requestAllowed=req=>pilot?.production?renderRequestAllowed(pilot,req):allowedRequest(pilot,req);
const token=()=>randomBytes(32).toString('hex');
const matchesToken=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length===64&&b.length===64&&equalSecret(a,b);
const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, {
  maxHttpBufferSize: 8 * 1024 * 1024,
  allowRequest: (req,done)=>{if(pilot)return done(null,requestAllowed(req)&&(io.engine?.clientsCount||0)<pilot.maxConnections);const origin=req.headers.origin;done(null,!origin||/^http:\/\/(localhost|127\.0\.0\.1):(3000|5173|[1-9][0-9]{3,4})$/.test(origin));}
});

const PORT = process.env.PORT || 3000;

app.use((req,res,next)=>{
  res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');
  if(pilot?.production){res.setHeader('Strict-Transport-Security','max-age=31536000');res.setHeader('Cache-Control','no-store');if(req.method==='GET'&&req.path==='/healthz'&&allowedRequest(pilot,req))return res.status(200).type('text').send('ok');}
  if(pilot){if(!requestAllowed(req)&&!entryNavigationAllowed(pilot,req))return res.status(403).json({error:'Origin not allowed'});return next();}
  if(!['localhost','127.0.0.1'].includes(req.hostname))return res.status(403).json({error:'Local preview only'});
  if(req.headers.origin&&!/^http:\/\/(localhost|127\.0\.0\.1):[0-9]+$/.test(req.headers.origin))return res.status(403).json({error:'Local preview only'});
  next();
});
// No public JSON-write HTTP routes; submissions use bounded authenticated socket events.

// Helper to detect local LAN IP
function getLocalIpAddress() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return 'localhost';
}

const localIp = '127.0.0.1';

// Load initial questions
let defaultQuestions = [];
try {
  const questionsPath = path.join(__dirname, '../public/questions.json');
  if (fs.existsSync(questionsPath)) {
    defaultQuestions = JSON.parse(fs.readFileSync(questionsPath, 'utf8'));
  } else {
    const srcQuestionsPath = path.join(__dirname, '../src/data/questions.json');
    if (fs.existsSync(srcQuestionsPath)) {
      defaultQuestions = JSON.parse(fs.readFileSync(srcQuestionsPath, 'utf8'));
    }
  }
} catch (e) {
  console.error('Error loading default questions:', e);
}

// In-Memory Sessions Store (live running sessions)
const sessions = new Map();
const joinOrigin=pilot?.origin||'http://127.0.0.1:'+PORT;
// A closed session is deliberately not recoverable. Release all room memberships
// and timers together, for either expiry or an authenticated presenter close.
function disposeSession(session,reason,excludeSocket){
 const code=session.code;
 if(session.timerInterval)clearInterval(session.timerInterval);
 session.timerInterval=null;sessions.delete(code);
 const room=io.to(code);
 (excludeSocket?room.except(excludeSocket):room).emit('sessions_cleared',{sessionCode:code,reason});
 for(const member of io.sockets.sockets.values()){
  if(member.data.pilotMembership?.code===code)delete member.data.pilotMembership;
  if(member.rooms.has(code))member.leave(code);
 }
}
if(pilot){const sweep=setInterval(()=>{for(const s of sessions.values())if(isExpired(s,Date.now(),pilot.lifetimeMs))disposeSession(s,'expired');},30000);sweep.unref();}
const eligibleCount=(session,index=session.currentQuestionIndex)=>session.participants.filter(p=>eligibleForActivity(p,index)).length;
function wrongMembership(socket,session,role){const m=socket.data.pilotMembership;return !!(pilot&&m&&(m.code!==session.code||m.role!==role));}
const publicParticipant=p=>({id:p.id,name:p.name,phone:'',score:p.score,rank:p.currentRank,currentRank:p.currentRank,previousRank:p.previousRank,rankDelta:p.rankDelta,connected:p.connected});
const publicLeaderboard=(session,ownId=null)=>[...session.participants].sort((a,b)=>b.score-a.score).map(p=>({...publicParticipant(p),...(p.id===ownId?{answers:p.answers}:{} )}));
const participantFor=(session,socket)=>session?.participants.find(p=>p.socketId===socket.id&&p.connected);
function attachSocket(session,person,socket){
 const oldId=person?person.socketId:session.trainerSocketId;
 if(oldId&&oldId!==socket.id)io.sockets?.sockets?.get(oldId)?.leave(session.code);
 if(person){person.socketId=socket.id;person.connected=true;}else session.trainerSocketId=socket.id;
 socket.join(session.code);
 if(pilot)socket.data.pilotMembership={code:session.code,role:person?'participant':'trainer'};
}
function gradedQuestion(q){
 if(['curve','wordcloud','text','simulation'].includes(q.type))return false;
 if(q.type==='pointmap')return !!q.mapGraded;
 if(q.type==='research')return !!q.researchGraded&&!participationPrediction(q);
 if(q.type==='brain')return !!q.brainGraded;
 return true;
}
function completionCount(session, index=session.currentQuestionIndex) {
 const q=session.questions[index];
 if(q?.type==='text')return 0;
 if(['pointmap','matching','simulation','research','brain'].includes(q?.type))return (session.spatialSubmissions?.[index]||[]).length;
 if(q?.type==='curve')return (session.curveSubmissions?.[index]||[]).length;
 if(q?.type==='wordcloud')return new Set((session.wordCloudSubmissions?.[index]||[]).map(x=>x.participantId).filter(Boolean)).size;
 return session.participants.filter(p=>p.answers[index]!==undefined).length;
}
function completionPayload(session) {return {questionIndex:session.currentQuestionIndex,answeredCount:completionCount(session),totalParticipants:eligibleCount(session)};}
function textState(session){const q=session.questions[session.currentQuestionIndex];return {questionIndex:session.currentQuestionIndex,visibleLines:textLines(q).slice(0,session.textVisible||0),textTotal:textLines(q).length};}
function broadcastText(session){io.to(session.code).emit('text_reveal_updated',textState(session));}
function thumbsState(session){return {questionIndex:session.currentQuestionIndex,...reactionSummary(session.thumbVotes)};}
function spatialResults(session,index=session.currentQuestionIndex){const q=session.questions[index];if(!['pointmap','matching','simulation','research','brain'].includes(q?.type))return {};const entries=session.spatialSubmissions?.[index]||[];if(q.type==='brain')return {...brainReveal(q),brainResults:entries.map(({participantId,label,color,response,isCorrect,pointsEarned})=>({label,color,response,isCorrect,pointsEarned}))};if(q.type==='research')return {...revealResearch(q),researchResults:entries.map(({participantId,label,color,response,pointsEarned,correctCount,total,isCorrect})=>({label,color,response,pointsEarned,correctCount,total,isCorrect}))};if(q.type==='simulation')return {simulationResults:entries.map(({participantId,label,color,response})=>({label,color,response}))};return q.type==='pointmap'?{mapResults:entries.map(({participantId,...r})=>r),mapTarget:q.mapGraded?q.mapTarget:undefined,mapRadius:q.mapGraded?q.mapRadius:undefined}:{matchResults:entries.map(({participantId,...r})=>r),matchKey:matchKey(q)};}
function liveSnapshot(session){
 const i=session.currentQuestionIndex,q=session.questions[i];if(!q||q.resultsMode==='reveal'||q.type==='text')return null;
 const fields={pointmap:['mapResults','point'],matching:['matchResults','selection'],simulation:['simulationResults','response'],research:['researchResults','response'],brain:['brainResults','response']};
 if(q.type==='curve')return {curves:(session.curveSubmissions?.[i]||[]).map(({label,color,points})=>({label,color,points}))};
 if(q.type==='wordcloud')return {words:(session.wordCloudSubmissions?.[i]||[]).map(({text})=>text)};
 if(fields[q.type]){const [key,field]=fields[q.type];return {[key]:(session.spatialSubmissions?.[i]||[]).map(e=>({label:e.label,color:e.color,[field]:e[field]}))};}
 const n=completionCount(session,i);return {optionDist:(q.options||[]).map((_,j)=>{const count=session.participants.filter(p=>p.answers[i]?.selectedOption===j).length;return {count,pct:n?Math.round(count/n*100):0};})};
}
function publishLive(session){const data=liveSnapshot(session);if(data&&session.trainerSocketId)io.to(session.trainerSocketId).emit('live_results',{questionIndex:session.currentQuestionIndex,data});}
function resetActivityUI(session){session.textVisible=initialTextCount(session.questions[session.currentQuestionIndex]);session.thumbVotes={};}


// Helper to calculate scores, rankings and deltas
function updateSessionRankings(session) {
  if(simpleSession(session.questions)){for(const ranked of sharedRanks(session.participants)){const p=session.participants.find(x=>x.id===ranked.id);p.previousRank=p.currentRank;p.currentRank=ranked.currentRank;p.rankDelta=p.previousRank-p.currentRank;}return;}
  const sorted = [...session.participants].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const aTimes = Object.values(a.answers).map(ans => ans.responseTimeMs || 30000);
    const bTimes = Object.values(b.answers).map(ans => ans.responseTimeMs || 30000);
    const aAvg = aTimes.length ? aTimes.reduce((s, v) => s + v, 0) / aTimes.length : 999999;
    const bAvg = bTimes.length ? bTimes.reduce((s, v) => s + v, 0) / bTimes.length : 999999;
    return aAvg - bAvg;
  });

  sorted.forEach((participant, idx) => {
    const newRank = idx + 1;
    participant.previousRank = participant.currentRank || newRank;
    participant.currentRank = newRank;
    participant.rankDelta = participant.previousRank - newRank;
  });
}

function scorecardFor(session,p){
 return Object.entries(p.answers).filter(([i,a])=>!a.pending&&simpleScoring(session.questions[i])&&scoringRule(session.questions[i])).map(([i,a])=>({slide:Number(i)+1,title:session.questions[i].question,rule:scoringRule(session.questions[i]),points:a.pointsEarned||0})).sort((a,b)=>a.slide-b.slide);
}
function publishStandings(session){
 updateSessionRankings(session);
 io.to(session.code).emit('participants_updated',{participants:session.participants.map(publicParticipant),count:session.participants.length});
 if(simpleSession(session.questions))for(const p of session.participants)if(p.connected)io.to(p.socketId).emit('scorecard_updated',scorecardFor(session,p));
}
// Helper to compute session analytics
function revealedState(session,analytics=calculateSessionAnalytics(session)){
 const currQ=session.questions[session.currentQuestionIndex],currQA=analytics.questionAnalytics[session.currentQuestionIndex];
 return {
        ...spatialResults(session),
        wordCloudWords:(session.wordCloudSubmissions?.[session.currentQuestionIndex]||[]).map(({text})=>text),
        questionIndex: session.currentQuestionIndex,
        correctAnswer: currQ.correctAnswer,
        referenceCurve:currQ.type==='curve'?curveReference(currQ):undefined,
        curves: currQ.type === 'curve' ? (session.curveSubmissions?.[session.currentQuestionIndex] || []).map(({participantId,...curve})=>curve) : undefined,
        afterMedia: currQ.type === 'sequence' ? currQ.afterMedia : undefined,
        afterPreset: currQ.type === 'sequence' ? currQ.afterPreset : undefined,
        explanation: currQ.explanation,
        optionDist: currQA.optionDist,
        answeredCount: currQA.answeredCount,
        notAnsweredCount: currQA.notAnsweredCount,
        correctCount: currQA.correctCount,
        accuracyPct: currQA.accuracyPct,
        leaderboard: publicLeaderboard(session).slice(0,10)
      };
}
function calculateSessionAnalytics(session) {
  const totalQuestions = session.questions.length;
  const totalParticipants = session.participants.length;

  const questionAnalytics = session.questions.map((q, qIndex) => {
    let answeredCount = 0;
    let correctCount = 0;
    const optionCounts = Array.from({length: Math.max(4, q.options?.length || 0)}, () => 0);
    let totalResponseTime = 0;

    session.participants.forEach(p => {
      const ans = p.answers[qIndex];
      if (ans && ((ans.selectedOption !== null && ans.selectedOption !== undefined)||ans.spatial===true)) {
        answeredCount++;
        if (Number.isInteger(ans.selectedOption) && ans.selectedOption >= 0 && ans.selectedOption < optionCounts.length) {
          optionCounts[ans.selectedOption]++;
        }
        if (ans.isCorrect) correctCount++;
        totalResponseTime += (ans.responseTimeMs || 0);
      }
    });

    if (['curve','wordcloud','text','pointmap','matching','simulation','research','brain'].includes(q.type)) answeredCount = completionCount(session,qIndex);
    const eligible=eligibleCount(session,qIndex);
    const notAnsweredCount = eligible - answeredCount;
    const graded=gradedQuestion(q);
    const accuracyPct = graded&&eligible>0 ? Math.round((correctCount / eligible) * 100) : null;
    const avgResponseTimeMs = answeredCount > 0 ? Math.round(totalResponseTime / answeredCount) : 0;

    const optionDist = optionCounts.map(count => ({
      count,
      pct: eligible > 0 ? Math.round((count / eligible) * 100) : 0
    }));

    return {
      questionId: q.id,
      questionIndex: qIndex,
      question: q.question,
      category: q.category || 'General',
      difficulty: q.difficulty || 'Medium',
      correctAnswer: q.correctAnswer,
      explanation: q.explanation || '',
      totalParticipants:eligible,
      answeredCount,
      notAnsweredCount,
      correctCount,
      incorrectCount: graded ? answeredCount - correctCount : 0,
      type: q.type || 'mcq',
      graded,
      accuracyPct,
      avgResponseTimeMs,
      optionCounts,
      optionDist
    };
  });

  // Category analytics
  const categoriesMap = {};
  questionAnalytics.filter(qa=>qa.graded).forEach(qa => {
    const cat = qa.category || 'General';
    if (!categoriesMap[cat]) {
      categoriesMap[cat] = {
        category: cat,
        totalQuestions: 0,
        totalAttempts: 0,
        totalCorrect: 0
      };
    }
    categoriesMap[cat].totalQuestions++;
    categoriesMap[cat].totalAttempts += qa.totalParticipants;
    categoriesMap[cat].totalCorrect += qa.correctCount;
  });

  const categoryAnalytics = Object.values(categoriesMap).map(cat => ({
    category: cat.category,
    totalQuestions: cat.totalQuestions,
    accuracyPct: cat.totalAttempts > 0 ? Math.round((cat.totalCorrect / cat.totalAttempts) * 100) : 0
  })).sort((a, b) => a.accuracyPct - b.accuracyPct);

  // Summary Metrics
  const scores = session.participants.map(p => p.score);
  const avgScore = scores.length > 0 ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 0;
  const maxScore = scores.length > 0 ? Math.max(...scores) : 0;
  const minScore = scores.length > 0 ? Math.min(...scores) : 0;

  const gradedQuestionCount=session.questions.filter(gradedQuestion).length;
  const totalPossibleAnswers = questionAnalytics.filter(q=>q.graded).reduce((sum,q)=>sum+q.totalParticipants,0);
  let totalCorrectOverall = 0;
  session.participants.forEach(p => {
    Object.entries(p.answers).forEach(([index,a]) => {
      if (gradedQuestion(session.questions[index])&&a.isCorrect) totalCorrectOverall++;
    });
  });
  const avgAccuracy = totalPossibleAnswers > 0 ? Math.round((totalCorrectOverall / totalPossibleAnswers) * 100) : null;

  return {
    totalQuestions,
    gradedQuestionCount,
    totalParticipants,
    avgScore,
    maxScore,
    minScore,
    avgAccuracy,
    questionAnalytics,
    categoryAnalytics,
    leaderboard: session.participants.map(p => ({
      id: p.id,
      studentId: p.studentId,
      phone: p.phone,
      name: p.name,
      score: p.score,
      currentRank: p.currentRank,
      previousRank: p.previousRank,
      rankDelta: p.rankDelta,
      connected: p.connected,
      answersCount: Object.keys(p.answers).length,
      answers: p.answers
    }))
  };
}

// REST API Endpoints
// Disable inherited profile and administrative APIs during the local preview.
app.use('/api',(req,res,next)=>{
 if(req.method==='GET'&&req.path==='/info')return next();
 if(req.method==='GET'&&req.path==='/trainers')return res.json({success:true,trainers:[]});
 if(req.method==='GET'&&req.path==='/active-sessions')return res.json({success:true,sessions:[]});
 return res.status(403).json({success:false,error:'Legacy data API disabled in local preview'});
});
app.get('/api/info', (req, res) => {
  res.json({
    status: 'ok',
    serverIp: localIp,
    port: PORT,
    activeSessions: sessions.size,
    joinUrl: joinOrigin,pilot:!!pilot
  });
});

// Socket.io Real-time Event Handling
io.on('connection', (socket) => {
  if(pilot){const all={},auth={};socket.use((packet,next)=>{const [event,payload]=packet;const cb=typeof packet.at(-1)==='function'?packet.at(-1):null;const reject=error=>{if(cb)cb({success:false,error});};if(!rateAllowed(all,Date.now(),180,60000))return reject('Too many requests.');if(['create_session','join_session','get_session_state','reconnect_trainer'].includes(event)&&!rateAllowed(auth,Date.now(),20,60000))return reject('Too many access attempts.');if(event!=='leave_session'&&(!payload||typeof payload!=='object'||Array.isArray(payload)))return reject('Invalid request.');if(packet.length>(event==='leave_session'?2:3)||packet.length===3&&!cb)return reject('Invalid request.');if(event!=='create_session'&&event!=='leave_session'&&JSON.stringify(payload).length>65536)return reject('Request too large.');if(event!=='create_session'&&event!=='leave_session'&&typeof payload.sessionCode!=='string')return reject('Invalid session code.');next();});}

  // Trainer creates a session
  socket.on('create_session', ({ trainerName, sessionCode, timerDuration = 30, speedBonusEnabled = true, showTopic = false, customQuestions = null,presenterSecret }, callback) => {
    try {
      if(pilot){if(!equalSecret(pilot.secret,presenterSecret))return callback&&callback({success:false,error:'Presenter access denied.'});if(socket.data.pilotMembership)return callback&&callback({success:false,error:'Leave your current session first.'});if(!Array.isArray(customQuestions)||customQuestions.length<1||customQuestions.length>100||customQuestions.some(q=>!q||typeof q!=='object'||typeof q.question!=='string'||q.question.length>3000||!Array.isArray(q.options)||q.options.some(o=>typeof o!=='string'||o.length>3000))||launchProblem({questions:customQuestions}))return callback&&callback({success:false,error:'Invalid presentation.'});}
      const code = (typeof sessionCode==='string'&&sessionCode?sessionCode:'GM-'+randomBytes(3).toString('hex')).toUpperCase().trim();
      if(!/^[A-Z0-9-]{4,12}$/.test(code)||sessions.has(code)||sessions.size>=(pilot?.maxSessions||30))return callback&&callback({success:false,error:'Session code unavailable or local session limit reached.'});
      const questionSet = ((customQuestions && customQuestions.length > 0) ? customQuestions : defaultQuestions).map(q => ({...q, beforeMedia: safeMedia(q.beforeMedia), afterMedia: safeMedia(q.afterMedia),mapImage:safeMedia(q.mapImage),...(q.type==='simulation'?simulationConfig(q):{}),...(q.type==='research'?normalizeResearch(q):{})}));
      if(questionSet.some(q=>q.type==='brain'&&brainProblem(q)))return callback&&callback({success:false,error:'Check anatomy activity settings before presenting.'});
      for(const q of questionSet)if(q.type==='brain')Object.assign(q,normalizeBrain(q));
      if(questionSet.some(q=>q.type==='research'&&researchProblem(q)))return callback&&callback({success:false,error:'Check research activity settings before presenting.'});

      const newSession = {
        code,createdAt:Date.now(),inviteToken:pilot?token():undefined,
        trainerName: typeof trainerName==='string'?trainerName.slice(0,80)||'Trainer':'Trainer',
        trainerSocketId: socket.id,
        trainerToken:token(),
        status: 'ready',
        timerDuration: timerSeconds(timerDuration),
        speedBonusEnabled: !simpleSession(questionSet)&&Boolean(speedBonusEnabled),
        showTopic: Boolean(showTopic),
        currentQuestionIndex: 0,
        questionState: 'active',
        questionStartTime: null,
        timeRemaining: timerSeconds(timerDuration),
        timerInterval: null,
        questions: questionSet,
        participants: [],
        completedQuestions: [],
        pastActivityIndices: new Set(),
        qaQuestions: [],
        wordCloudSubmissions: {},
        curveSubmissions: {},
        spatialSubmissions:{},
        textVisible:0,
        thumbVotes:{}
      };

      sessions.set(code, newSession);
      socket.join(code);
      if(pilot)socket.data.pilotMembership={code,role:'trainer'};

      // Local preview: do not persist presenter or participant identities.

      console.log('[Session Created]');

      if (callback) {
        callback({
          success: true,
          sessionCode: code,
          trainerToken:newSession.trainerToken,inviteToken:newSession.inviteToken,
          localIp,
          port: PORT,
          joinUrl: joinOrigin,
          session: {
            code,
            trainerName: newSession.trainerName,
            status: newSession.status,
            timerDuration: newSession.timerDuration,
            speedBonusEnabled: newSession.speedBonusEnabled,
            showTopic: newSession.showTopic,
            totalQuestions: newSession.questions.length,
            participantsCount: 0,
            participants: []
          }
        });
      }
    } catch (e) {
      if (callback) callback({ success: false, error: e.message });
    }
  });

  // Trainer reconnects to an existing active session
  socket.on('reconnect_trainer', ({ sessionCode, trainerName, trainerToken }, callback) => {
    try {
      const code = (typeof sessionCode==='string'?sessionCode:'').toUpperCase().trim();
      const session = sessions.get(code);
      if (!session) {
        return callback && callback({ success: false, error: 'Session not found or is no longer active.' });
      }

      if(wrongMembership(socket,session,'trainer'))return callback&&callback({success:false,error:'Leave your current session first.'});
      if(session.trainerSocketId!==socket.id&&!matchesToken(session.trainerToken,trainerToken))return callback&&callback({success:false,error:'Presenter authentication required.'});
      attachSocket(session,null,socket);

      console.log('[Trainer Reconnected]');

      const analytics = calculateSessionAnalytics(session);
      const currQ = session.questions[session.currentQuestionIndex];

      let answeredCount = 0;
      session.participants.forEach(p => {
        // Completion is calculated below by activity type.
      });

      const participantList = session.participants.map(p => ({
        id: p.id,
        name: p.name,
        phone: p.phone,
        score: p.score,
        rank: p.currentRank,
        connected: p.connected
      }));

      const payload = {
        success: true,
        sessionCode: code,
        trainerName: session.trainerName,inviteToken:session.inviteToken,
        status: session.status,
        currentQuestionIndex: session.currentQuestionIndex,
        questionState: session.questionState,
        timeRemaining: session.timeRemaining,
        timerDuration: session.timerDuration,
        activeDuration: activityDuration(session.questions[session.currentQuestionIndex],session.timerDuration),
        activityUI: {textVisible:session.textVisible||0,thumbs:thumbsState(session)},
        speedBonusEnabled: session.speedBonusEnabled,
        showTopic: session.showTopic !== undefined ? session.showTopic : false,
        totalQuestions: session.questions.length,
        participantsCount: session.participants.length,
        participants: participantList,
        completedQuestions: session.completedQuestions,
        currentQuestion: currQ ? { index: session.currentQuestionIndex, total: session.questions.length, ...currQ } : null,
        liveAnswerCount: {
          answeredCount: completionCount(session),
          totalParticipants: eligibleCount(session)
        },
        liveResults:liveSnapshot(session),
        analytics
      };

      if (currQ && session.questionState === 'revealed') {
        const qa=analytics.questionAnalytics[session.currentQuestionIndex];
        payload.revealData={...qa,...spatialResults(session),referenceCurve:currQ.type==='curve'?curveReference(currQ):undefined,curves:currQ.type==='curve'?(session.curveSubmissions?.[session.currentQuestionIndex]||[]).map(({participantId,...curve})=>curve):undefined,afterMedia:currQ.afterMedia,afterPreset:currQ.afterPreset,leaderboard:publicLeaderboard(session).slice(0,10)};
      }
      if (callback) callback(payload);
    } catch (e) {
      if (callback) callback({ success: false, error: e.message });
    }
  });

  // Trainer toggles topic / category visibility live
  socket.on('toggle_topic_visibility', ({ sessionCode }, callback) => {
    const session = sessions.get(sessionCode);
    if (!session || session.trainerSocketId!==socket.id) {
      if (callback) callback({ success: false, error: 'Session not found' });
      return;
    }

    session.showTopic = !session.showTopic;
    console.log('[Topic Toggle]');

    io.to(session.code).emit('topic_visibility_changed', {
      showTopic: session.showTopic
    });

    if (callback) {
      callback({ success: true, showTopic: session.showTopic });
    }
  });

  // Anonymous per-session identities. No student accounts, real names or phone numbers.
  socket.on('join_session', ({sessionCode,participantToken,nickname,inviteToken,joinAttemptToken}={},callback)=>{
    const reply=typeof callback==='function'?callback:()=>{};
    if(typeof sessionCode!=='string')return reply({success:false,error:'Enter a session code.'});
    const code=sessionCode.toUpperCase().trim(),session=sessions.get(code);
    if(!session||(pilot&&isExpired(session,Date.now(),pilot.lifetimeMs)))return reply({success:false,error:pilot?'Invitation invalid or expired.':'Session not found.'});
    if(wrongMembership(socket,session,'participant'))return reply({success:false,error:'Leave your current session first.'});
    let p=participantFor(session,socket);
    if(!p&&participantToken)p=session.participants.find(x=>matchesToken(x.token,participantToken));
    if(!p&&participantToken)return reply({success:false,error:'This saved participation has expired. Join again.'});
    // Recover a join whose acknowledgement was lost. This is a separate, secret
    // per-tab credential; a nickname or invitation alone must never recover a seat.
    const validAttempt=typeof joinAttemptToken==='string'&&/^[a-f0-9]{64}$/.test(joinAttemptToken);
    if(!p&&validAttempt&&(!pilot||matchesToken(session.inviteToken,inviteToken)))p=session.participants.find(x=>matchesToken(x.joinAttemptToken,joinAttemptToken));
    const resumed=!!p;
    if(!p){
      if(pilot&&(!matchesToken(session.inviteToken,inviteToken)||!admissionOpen(session,Date.now(),pilot.lifetimeMs)))return reply({success:false,error:'Invitation invalid, expired or joining is closed.'});
      if(session.participants.length>=30)return reply({success:false,error:'Session is full.'});
      const number=session.participants.length+1;
      let name=cleanNickname(nickname);
      if(nickname!==undefined&&!name)return reply({success:false,error:'Choose a nickname of 1–24 characters.'});
      const taken=n=>session.participants.some(x=>x.name.toLowerCase()===n.toLowerCase());
      if(name&&taken(name))return reply({success:false,error:'That nickname is already taken. Choose another.'});
      if(!name){let suffix=number;do{name='Participant '+suffix++;}while(taken(name));}
      p={id:'p-'+randomBytes(12).toString('hex'),token:token(),joinAttemptToken:validAttempt?joinAttemptToken:undefined,name,phone:'',score:0,previousRank:number,currentRank:number,rankDelta:0,connected:true,socketId:socket.id,answers:{},missedSlides:missedAtJoin(session)};
      session.participants.push(p);
    }
    attachSocket(session,p,socket);
    updateSessionRankings(session);
    const participantList=session.participants.map(publicParticipant);
    io.to(code).emit('participants_updated',{participants:participantList,count:participantList.length});
    if(session.status!=='ready'){io.to(code).emit('live_answer_count',completionPayload(session));publishLive(session);}
    const q=session.questions[session.currentQuestionIndex],ans=p.answers[session.currentQuestionIndex];
    const submitted=!!ans||['curveSubmissions','spatialSubmissions'].some(k=>(session[k]?.[session.currentQuestionIndex]||[]).some(e=>e.participantId===p.id));
    reply({success:true,resumed,sessionCode:code,sessionExpiresAt:session.createdAt+(pilot?.lifetimeMs||6*60*60*1000),participantToken:p.token,participant:publicParticipant(p),missedSlides:p.missedSlides||[],scorecard:scorecardFor(session,p),sessionStatus:session.status,currentQuestionIndex:session.currentQuestionIndex,currentQuestion:session.status==='ready'?null:{index:session.currentQuestionIndex,total:session.questions.length,id:q.id,question:q.question,options:q.options,category:q.category,difficulty:q.difficulty,...publicActivity(q,session.textVisible)},questionState:session.questionState,timeRemaining:session.timeRemaining,timerDuration:session.timerDuration,activeDuration:activityDuration(q,session.timerDuration),activityUI:{textVisible:session.textVisible||0,thumbs:thumbsState(session)},speedBonusEnabled:session.speedBonusEnabled,totalQuestions:session.questions.length,participants:participantList,selectedOption:ans?.selectedOption??null,isAnswerSubmitted:submitted,...(session.questionState==='revealed'?{revealData:revealedState(session),lastAnswerResult:ans??null}:{} )});
  });

  // Trainer starts the quiz
  socket.on('start_quiz', ({ sessionCode }) => {
    const session = sessions.get(sessionCode);
    if (!session || session.trainerSocketId!==socket.id) return;

    if(pilot&&session.status!=='ready')return;
    session.status = 'running';
    
    session.currentQuestionIndex = 0;
    session.questionState = 'active';
    session.questionStartTime = Date.now();
    resetActivityUI(session);
    startTimer(session);

    const q = session.questions[0];
    const participantQuestion = {
      index: 0,
      total: session.questions.length,
      id: q.id,
      question: q.question,
      options: q.options,
      difficulty: q.difficulty,
      category: q.category,
          ...publicActivity(q,session.textVisible)
    };

    const trainerQuestion = {
      index: 0,
      total: session.questions.length,
      ...q
    };

    io.to(session.code).emit('quiz_started', {
      sessionStatus: 'running',
      liveAnswerCount:completionPayload(session),
      currentQuestionIndex: 0,
      totalQuestions: session.questions.length,
      timerDuration: session.timerDuration,
      activeDuration: session.timeRemaining,
      activityUI:{textVisible:session.textVisible||0,thumbs:thumbsState(session)},
      question: participantQuestion
    });

    socket.emit('trainer_question', trainerQuestion);
    io.to(session.code).except(session.trainerSocketId).emit('participant_question', participantQuestion);
  });

  // Timer runner
  function startTimer(session) {
    if (session.timerInterval) clearInterval(session.timerInterval);
    session.timerInterval = null;
    session.timeRemaining = activityDuration(session.questions[session.currentQuestionIndex], session.timerDuration);
    if (session.timeRemaining <= 0) return;

    session.timerInterval = setInterval(() => {
      if (session.status === 'paused') return;

      session.timeRemaining--;
      io.to(session.code).emit('timer_tick', { timeRemaining: session.timeRemaining });

      if (session.timeRemaining <= 0) {
        clearInterval(session.timerInterval);
        session.timerInterval = null;
        autoCloseQuestion(session);
      }
    }, 1000);
  }

  function autoCloseQuestion(session,showReveal=true) {
    if(session.questionState==='revealed')return;
    session.questionState = 'revealed';
    session.pastActivityIndices.add(session.currentQuestionIndex);
    const index=session.currentQuestionIndex,q0=session.questions[index];
    if(['pointmap','matching','research','brain'].includes(q0?.type))for(const entry of session.spatialSubmissions?.[index]||[]){const p=session.participants.find(p=>p.id===entry.participantId);if(!p||p.answers[index])continue;const result=scoreWithPolicy(q0,q0.type==='pointmap'?scoreMap(q0,entry.point):q0.type==='research'?scoreResearch(q0,entry.response):q0.type==='brain'?scoreBrain(q0,entry.response):scoreMatch(q0,entry.selection));Object.assign(entry,result);p.score+=result.pointsEarned;p.answers[index]={...result,selectedOption:null,spatial:true,responseTimeMs:entry.responseTimeMs};}
    if(['mcq','sequence'].includes(q0?.type||'mcq'))for(const p of session.participants){
      const ans=p.answers[index];if(!ans?.pending)continue;
      const isCorrect=ans.selectedOption===q0.correctAnswer,duration=activityDuration(q0,session.timerDuration),basePoints=isCorrect?(simpleScoring(q0)?1:100):0;
      const speedBonus=isCorrect&&q0.type!=='sequence'&&session.speedBonusEnabled&&duration>0?Math.round(Math.max(0,1-ans.responseTimeMs/(duration*1000))*50):0;
      Object.assign(ans,{pending:false,isCorrect,basePoints,speedBonus,pointsEarned:basePoints+speedBonus});p.score+=ans.pointsEarned;
    }
    if(simpleScoring(q0)&&q0.type==='curve')for(const entry of session.curveSubmissions?.[index]||[]){const p=session.participants.find(p=>p.id===entry.participantId);if(p&&!p.answers[index])p.answers[index]={isCorrect:null,pointsEarned:0,selectedOption:null};}
    publishStandings(session);
    if(!showReveal)return;
    for(const p of session.participants){const ans=p.answers[index];if(ans&&p.connected)io.to(p.socketId).emit('private_answer_result',{questionIndex:index,...ans,currentScore:p.score});}
    const analytics = calculateSessionAnalytics(session);
    const currQA = analytics.questionAnalytics[session.currentQuestionIndex];
    const q = session.questions[session.currentQuestionIndex];

    io.to(session.code).emit('answer_revealed', {
      questionIndex: session.currentQuestionIndex,
      ...spatialResults(session),
      wordCloudWords:q.type==='wordcloud'?(session.wordCloudSubmissions?.[index]||[]).map(({text})=>text):undefined,
      correctAnswer: q.correctAnswer,
      explanation: q.explanation,
      optionDist: currQA.optionDist,
      referenceCurve:q.type==='curve'?curveReference(q):undefined,
      curves: q.type === 'curve' ? (session.curveSubmissions?.[session.currentQuestionIndex] || []).map(({participantId,...curve})=>curve) : undefined,
      afterMedia: q.type === 'sequence' ? q.afterMedia : undefined,
      afterPreset: q.type === 'sequence' ? q.afterPreset : undefined,
      answeredCount: currQA.answeredCount,
      notAnsweredCount: currQA.notAnsweredCount,
      correctCount: currQA.correctCount,
      accuracyPct: currQA.accuracyPct,
      leaderboard: publicLeaderboard(session).slice(0,10)
    });
  }

  // Participant submits an answer
  socket.on('submit_answer', ({ sessionCode, participantName, participantPhone, questionIndex, selectedOption, responseTimeMs }, callback) => {
    const session = sessions.get(sessionCode);
    if (!session) return callback && callback({ success: false, error: 'Session not found' });

    if (session.status!=='running'||session.questionState !== 'active') {
      return callback && callback({ success: false, error: 'Question is already closed.' });
    }

    const participant = participantFor(session,socket);
    if (!participant) return callback && callback({ success: false, error: 'Participant not found' });

    if (!eligibleForActivity(participant,questionIndex)) return callback&&callback({success:false,error:'This activity was completed before you joined.'});
    if (participant.answers[questionIndex] !== undefined) {
      return callback && callback({ success: false, error: 'Answer already submitted.' });
    }

    const q = session.questions[questionIndex];
    if (questionIndex !== session.currentQuestionIndex || !q || ['curve','text','wordcloud','pointmap','matching','simulation','research','brain'].includes(q.type) || !Number.isInteger(selectedOption) || selectedOption < 0 || selectedOption >= (q.options?.length || 0)) return callback && callback({success:false,error:'Invalid or inactive question.'});
    const duration=activityDuration(q,session.timerDuration);
    const elapsed=duration>0?Math.max(0,duration-session.timeRemaining)*1000:Math.max(0,Date.now()-session.questionStartTime);
    participant.answers[questionIndex]={selectedOption,responseTimeMs:elapsed,pending:true};
    
    let answeredCount = 0;
    session.participants.forEach(p => {
      if (p.answers[questionIndex] !== undefined) answeredCount++;
    });

    io.to(session.code).emit('live_answer_count', {
      questionIndex,
      answeredCount: completionCount(session),
      totalParticipants: eligibleCount(session)
    });

    publishLive(session);
    if (callback) {
      callback({
        success: true,
        selectedOption
      });
    }

    if (answeredCount === eligibleCount(session) && eligibleCount(session) > 0) {
      io.to(session.code).emit('all_participants_answered', { questionIndex });
    }
  });

  // Curves remain server-side until the presenter reveals the activity.
  socket.on('submit_spatial', ({sessionCode,questionIndex,response}={},callback)=>{
    const reply=typeof callback==='function'?callback:()=>{};
    const session=sessions.get(sessionCode);
    if(!session||session.status!=='running'||session.questionState!=='active'||questionIndex!==session.currentQuestionIndex)return reply({success:false,error:'This activity is closed.'});
    const q=session.questions[questionIndex],index=session.participants.findIndex(p=>p.socketId===socket.id&&p.connected);
    if(isExploreSimulation(q))return reply({success:false,error:'This simulation is private exploration; no responses are collected.'});
    if(index<0||!['pointmap','matching','simulation','research','brain'].includes(q?.type))return reply({success:false,error:'Join the active session first.'});
    if(!eligibleForActivity(session.participants[index],questionIndex))return reply({success:false,error:'This activity was completed before you joined.'});
    const participantId=session.participants[index].id,entries=(session.spatialSubmissions||={})[questionIndex]||=[];
    if(entries.some(r=>r.participantId===participantId))return reply({success:false,error:'Already submitted.'});
    const value=q.type==='pointmap'?normalizePoint(response):q.type==='simulation'?normalizeSimulation(q.simKind,response):q.type==='research'?normalizeResearchResponse(q,response):q.type==='brain'?normalizeBrainHit(q,response):normalizeMatch(q,response);
    if(!value||(q.type==='pointmap'&&q.mapGraded&&!validTarget(q)))return reply({success:false,error:'Invalid response or target configuration.'});
    entries.push({participantId,...curveIdentity(index),...(q.type==='pointmap'?{point:value}:['simulation','research','brain'].includes(q.type)?{response:value}:{selection:value}),responseTimeMs:Math.max(0,Date.now()-(session.questionStartTime||Date.now()))});
    if(simpleScoring(q)&&q.type==='pointmap'&&!q.mapGraded){const p=session.participants[index],result=scoreWithPolicy(q,scoreMap(q,value));Object.assign(entries[entries.length-1],result);p.answers[questionIndex]={...result,selectedOption:null,spatial:true};p.score+=result.pointsEarned;publishStandings(session);}
    reply({success:true,...(q.type==='brain'?{brainFeedback:personalBrainFeedback(q,value)}:{})});io.to(session.code).emit('live_answer_count',completionPayload(session));publishLive(session);
  });
  socket.on('submit_curve', ({sessionCode, questionIndex, points} = {}, callback) => {
    const reply = typeof callback === 'function' ? callback : () => {};
    const session = sessions.get(sessionCode);
    if (!session || session.status !== 'running' || session.questionState !== 'active' || questionIndex !== session.currentQuestionIndex || session.questions[questionIndex]?.type !== 'curve') return reply({success:false,error:'This drawing activity is not open.'});
    const index = session.participants.findIndex(p => p.socketId === socket.id && p.connected);
    if (index < 0) return reply({success:false,error:'Please join the session first.'});
    if(!eligibleForActivity(session.participants[index],questionIndex))return reply({success:false,error:'This activity was completed before you joined.'});
    const normalized = normalizeCurve(points);
    if (!normalized) return reply({success:false,error:'Draw a curve from left to right.'});
    const participantId = session.participants[index].id;
    const entries = (session.curveSubmissions ||= {})[questionIndex] ||= [];
    if (entries.some(c=>c.participantId===participantId)) return reply({success:false,error:'Prediction already submitted.'});
    entries.push({participantId,...curveIdentity(index),points:normalized});
    reply({success:true});
    io.to(session.code).emit('live_answer_count',{questionIndex,answeredCount:entries.length,totalParticipants:eligibleCount(session)});publishLive(session);
  });

  socket.on('reset_thumbs', ({sessionCode}={}) => {
    const session=sessions.get(sessionCode);
    if(!session||session.trainerSocketId!==socket.id)return;
    session.thumbVotes={};
    io.to(session.code).emit('thumbs_updated',thumbsState(session));
  });
  socket.on('reveal_text_line', ({sessionCode,questionIndex}={}) => {
    const session=sessions.get(sessionCode);
    if(!session||session.trainerSocketId!==socket.id||session.currentQuestionIndex!==questionIndex)return;
    const q=session.questions[questionIndex];
    if(q?.type!=='text')return;
    session.textVisible=Math.min(textLines(q).length,(session.textVisible||0)+1);
    broadcastText(session);
  });
  // Trainer manually reveals the answer
  socket.on('reveal_answer', ({ sessionCode }) => {
    const session = sessions.get(sessionCode);
    if (!session || session.trainerSocketId!==socket.id || session.questionState!=='active') return;
    const q=session.questions[session.currentQuestionIndex];
    if(isExploreSimulation(q))return;
    if(q?.type==='text'){if(socket.id===session.trainerSocketId){session.textVisible=Math.min(textLines(q).length,(session.textVisible||0)+1);broadcastText(session);}return;}

    if (session.timerInterval) {
      clearInterval(session.timerInterval);
      session.timerInterval = null;
    }

    autoCloseQuestion(session);
  });

  // Trainer shows Leaderboard
  socket.on('show_leaderboard', ({ sessionCode }) => {
    const session = sessions.get(sessionCode);
    if (!session || session.trainerSocketId!==socket.id) return;

    updateSessionRankings(session);
    const analytics = calculateSessionAnalytics(session);

    io.to(session.code).emit('display_leaderboard', {
      leaderboard: publicLeaderboard(session).slice(0,10),
      allParticipants: publicLeaderboard(session)
    });
  });

  // Trainer proceeds to Next Question
  socket.on('next_question', ({ sessionCode,advance=false }) => {
    const session = sessions.get(sessionCode);
    if (!session || session.trainerSocketId!==socket.id) return;

    const current=session.questions[session.currentQuestionIndex];
    if(advance!==true&&current?.type==='text' && (session.textVisible||0)<textLines(current).length){if(socket.id===session.trainerSocketId){session.textVisible++;broadcastText(session);}return;}
    if(current?.type!=='text'&&!isExploreSimulation(current)&&session.questionState==='active'){if(socket.id===session.trainerSocketId){if(session.timerInterval)clearInterval(session.timerInterval);session.timerInterval=null;autoCloseQuestion(session,advance!==true);}if(advance!==true)return;}
    if (!session.completedQuestions.includes(session.currentQuestionIndex)) {
      session.completedQuestions.push(session.currentQuestionIndex);
    }

    session.pastActivityIndices.add(session.currentQuestionIndex);
    const nextIndex = session.currentQuestionIndex + 1;

    if (nextIndex >= session.questions.length) {
      session.status = 'finished';
      session.questionState = 'closed';
      if (session.timerInterval) clearInterval(session.timerInterval);

      updateSessionRankings(session);
      const finalAnalytics = calculateSessionAnalytics(session);

      console.log('[Quiz Finished] In-memory session.');

      // Keep classroom responses in memory only. Presenter receives full report; each student receives only their own answers.
      io.to(session.trainerSocketId).emit('quiz_finished',{analytics:finalAnalytics,leaderboard:[...finalAnalytics.leaderboard].sort((a,b)=>b.score-a.score)});
      for(const p of session.participants)if(p.connected)io.to(p.socketId).emit('quiz_finished',{analytics:{totalQuestions:finalAnalytics.totalQuestions,gradedQuestionCount:finalAnalytics.gradedQuestionCount},leaderboard:publicLeaderboard(session,p.id)});
    } else {
      session.currentQuestionIndex = nextIndex;
      session.questionState = 'active';
      session.questionStartTime = Date.now();
      resetActivityUI(session);
      startTimer(session);

      const q = session.questions[nextIndex];
      const participantQuestion = {
        index: nextIndex,
        total: session.questions.length,
        id: q.id,
        question: q.question,
        options: q.options,
        difficulty: q.difficulty,
        category: q.category,
          ...publicActivity(q,session.textVisible)
      };

      const trainerQuestion = {
        index: nextIndex,
        total: session.questions.length,
        ...q
      };

      io.to(session.code).emit('question_changed', {
        currentQuestionIndex: nextIndex,
        liveAnswerCount:completionPayload(session),
        totalQuestions: session.questions.length,
        activeDuration:session.timeRemaining,activityUI:{textVisible:session.textVisible||0,thumbs:thumbsState(session)}
      });

      io.to(session.trainerSocketId).emit('trainer_question', trainerQuestion);
      io.to(session.code).except(session.trainerSocketId).emit('participant_question', participantQuestion);
    }
  });

  // Trainer jumps directly to a specific question
  socket.on('jump_to_question', ({ sessionCode, questionIndex }) => {
    const session = sessions.get(sessionCode);
    if (!session || session.trainerSocketId!==socket.id) return;
    if (!Number.isInteger(questionIndex)||questionIndex < 0 || questionIndex >= session.questions.length) return;

    if(session.currentQuestionIndex!==questionIndex&&['running','paused'].includes(session.status)){
      const previous=session.questions[session.currentQuestionIndex];
      // Direct navigation has the same scoring boundary as Next: accepted
      // answers are finalized without revealing the previous slide.
      if(previous?.type!=='text'&&!isExploreSimulation(previous)&&session.questionState==='active')autoCloseQuestion(session,false);
      session.pastActivityIndices.add(session.currentQuestionIndex);
    }
    session.currentQuestionIndex = questionIndex;
    session.questionState = 'active';
    session.questionStartTime = Date.now();
    resetActivityUI(session);
    startTimer(session);

    const q = session.questions[questionIndex];
    const participantQuestion = {
      index: questionIndex,
      total: session.questions.length,
      id: q.id,
      question: q.question,
      options: q.options,
      difficulty: q.difficulty,
      category: q.category,
          ...publicActivity(q,session.textVisible)
    };

    const trainerQuestion = {
      index: questionIndex,
      total: session.questions.length,
      ...q
    };

    io.to(session.code).emit('question_changed', {
      currentQuestionIndex: questionIndex,
      liveAnswerCount:completionPayload(session),
      totalQuestions: session.questions.length,
      activeDuration:session.timeRemaining,activityUI:{textVisible:session.textVisible||0,thumbs:thumbsState(session)}
    });

    io.to(session.trainerSocketId).emit('trainer_question', trainerQuestion);
    io.to(session.code).except(session.trainerSocketId).emit('participant_question', participantQuestion);
  });

  // Pause quiz
  socket.on('pause_quiz', ({ sessionCode }) => {
    const session = sessions.get(sessionCode);
    if (!session || session.trainerSocketId!==socket.id) return;

    if(pilot&&session.status!=='running')return;
    session.status = 'paused';
    io.to(session.code).emit('quiz_paused', { message: 'Quiz paused by trainer.' });
  });

  // Resume quiz
  socket.on('resume_quiz', ({ sessionCode }) => {
    const session = sessions.get(sessionCode);
    if (!session || session.trainerSocketId!==socket.id) return;

    if(pilot&&session.status!=='paused')return;
    session.status = 'running';
    io.to(session.code).emit('quiz_resumed');
  });

  // Reset / Restart session
  socket.on('restart_quiz', ({ sessionCode }) => {
    const session = sessions.get(sessionCode);
    if (!session || session.trainerSocketId!==socket.id) return;

    if (session.timerInterval) clearInterval(session.timerInterval);
    session.timerInterval=null;
    
    session.status = 'ready';
    session.currentQuestionIndex = 0;
    session.questionState = 'active';
    session.completedQuestions = [];
    session.pastActivityIndices.clear();
    session.curveSubmissions = {};
    session.spatialSubmissions = {};
    session.wordCloudSubmissions = {};
    resetActivityUI(session);

    session.participants.forEach(p => {
      p.score = 0;
      p.previousRank = 1;
      p.currentRank = 1;
      p.rankDelta = 0;
      p.answers = {};p.missedSlides=[];
    });

    const participantList = session.participants.map(p => ({ id: p.id, name: p.name, phone: p.phone, score: p.score, rank: p.currentRank, connected: p.connected }));

    if(pilot)publishStandings(session);
    io.to(session.code).emit('quiz_restarted', {
      sessionStatus: 'ready',
      participantsCount: session.participants.length,
      participants: participantList
    });
  });

  // Real-Time Floating Emoji Reactions
  socket.on('send_reaction', ({ sessionCode, emoji }={}) => {
    const session = sessions.get(sessionCode);
    const allowed=['❤️','👍','👎','🔥','👏','💡','🎉','🚀','😂'];
    if (!session || !allowed.includes(emoji)) return;
    const participant=session.participants.find(p=>p.socketId===socket.id&&p.connected);
    if(!participant && socket.id!==session.trainerSocketId)return;
    const now=Date.now();
    if(now-(socket.data.lastReaction||0)<300)return;
    socket.data.lastReaction=now;
    if(participant && ['👍','👎'].includes(emoji)){
      (session.thumbVotes||={})[participant.id]=emoji;
      io.to(session.code).emit('thumbs_updated',thumbsState(session));
    }
    io.to(session.code).emit('reaction_received', {
      id: now+'-'+Math.random(),emoji,senderName:'Anonymous',timestamp:now
    });
  });

  // Live Audience Q&A - Submit Question
  const handleQASubmit = ({ sessionCode, text, authorName, authorPhone }, callback) => {
    const session = sessions.get(sessionCode);
    if (!session || (!participantFor(session,socket)&&session.trainerSocketId!==socket.id)||typeof text!=='string'||!text.trim()||text.length>500||(session.qaQuestions||[]).length>=100) return callback && callback({ success: false, error: 'Session or text invalid' });

    if (!session.qaQuestions) session.qaQuestions = [];

    const newQA = {
      id: `qa-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      text: text.trim(),
      authorName: 'Anonymous',
      authorPhone: '',
      upvotes: 0,
      upvotedBy: [],
      answered: false,
      timestamp: Date.now()
    };

    session.qaQuestions.push(newQA);
    io.to(session.code).emit('qa_questions_updated', { qaQuestions: session.qaQuestions });

    if (callback) callback({ success: true, question: newQA });
  };

  socket.on('submit_qa_question', handleQASubmit);
  socket.on('post_qa_question', handleQASubmit);

  // Live Audience Q&A - Upvote Question
  socket.on('upvote_qa_question', ({ sessionCode, questionId, userPhone }, callback) => {
    const session = sessions.get(sessionCode);
    if (!session || !session.qaQuestions) return callback && callback({ success: false });
    const participant=participantFor(session,socket);if(!participant&&session.trainerSocketId!==socket.id)return callback&&callback({success:false});
    const q = session.qaQuestions.find(item => item.id === questionId);
    if (q) {
      const userKey = participant?.id || 'presenter';
      if (!q.upvotedBy) q.upvotedBy = [];

      if (!q.upvotedBy.includes(userKey)) {
        q.upvotedBy.push(userKey);
        q.upvotes = (q.upvotes || 0) + 1;
      } else {
        q.upvotedBy = q.upvotedBy.filter(k => k !== userKey);
        q.upvotes = Math.max(0, (q.upvotes || 0) - 1);
      }

      io.to(session.code).emit('qa_questions_updated', { qaQuestions: session.qaQuestions });
      if (callback) callback({ success: true, upvotes: q.upvotes });
    }
  });

  // Live Audience Q&A - Toggle / Mark Answered
  const handleQAToggleAnswered = ({ sessionCode, questionId, answered }, callback) => {
    const session = sessions.get(sessionCode);
    if (!session || session.trainerSocketId!==socket.id || !session.qaQuestions) return callback && callback({ success: false });

    const q = session.qaQuestions.find(item => item.id === questionId);
    if (q) {
      q.answered = answered !== undefined ? Boolean(answered) : !q.answered;
      io.to(session.code).emit('qa_questions_updated', { qaQuestions: session.qaQuestions });
      if (callback) callback({ success: true, answered: q.answered });
    }
  };

  socket.on('toggle_qa_answered', handleQAToggleAnswered);
  socket.on('mark_qa_answered', handleQAToggleAnswered);

  // Live Audience Q&A - Delete Question
  socket.on('delete_qa_question', ({ sessionCode, questionId }, callback) => {
    const session = sessions.get(sessionCode);
    if (!session || session.trainerSocketId!==socket.id || !session.qaQuestions) return callback && callback({ success: false });

    session.qaQuestions = session.qaQuestions.filter(item => item.id !== questionId);
    io.to(session.code).emit('qa_questions_updated', { qaQuestions: session.qaQuestions });
    if (callback) callback({ success: true });
  });

  // Live Word Cloud Submission
  const handleWordCloudSubmit = ({ sessionCode, word, questionIndex, participantPhone }, callback) => {
    const session = sessions.get(sessionCode);
    if (!session || typeof word!=='string' || !word.trim() || word.trim().length>250 || session.questionState!=='active' || session.status!=='running') return callback && callback({ success: false });
    const participant=session.participants.find(p=>p.socketId===socket.id&&p.connected);
    if(!participant)return callback&&callback({success:false});

    if (!session.wordCloudSubmissions) session.wordCloudSubmissions = {};
    const qIdx = questionIndex !== undefined ? questionIndex : session.currentQuestionIndex;
    if(qIdx!==session.currentQuestionIndex || session.questions[qIdx]?.type!=='wordcloud'||word.trim().length>(session.questions[qIdx].wordcloudMode==='open'?250:35))return callback&&callback({success:false});

    if(!eligibleForActivity(participant,qIdx))return callback&&callback({success:false,error:'This activity was completed before you joined.'});
    if (!session.wordCloudSubmissions[qIdx]) {
      session.wordCloudSubmissions[qIdx] = [];
    }

    if(session.wordCloudSubmissions[qIdx].filter(e=>e.participantId===participant.id).length>=10)return callback&&callback({success:false});
    session.wordCloudSubmissions[qIdx].push({
      text: word.trim(),
      participantId:participant.id,
      timestamp: Date.now()
    });

    if(simpleScoring(session.questions[qIdx])&&!participant.answers[qIdx]){participant.answers[qIdx]={...scoreWithPolicy(session.questions[qIdx],{isCorrect:null}),selectedOption:null};participant.score+=1;publishStandings(session);}
    const currentWords = session.wordCloudSubmissions[qIdx].map(({text,timestamp})=>({text,timestamp}));
    io.to(session.code).emit('live_answer_count',completionPayload(session));

    publishLive(session);
    if(callback)callback({success:true});

  };

  socket.on('submit_word_cloud', handleWordCloudSubmit);
  socket.on('submit_word', handleWordCloudSubmit);

  // Request live session state
  socket.on('get_session_state', ({ sessionCode, trainerToken, participantToken }={}, callback) => {
    const code = (typeof sessionCode==='string'?sessionCode:'').toUpperCase().trim();
    const session = sessions.get(code);
    if (!session) return callback && callback({ success: false, error: 'Session not active' });

    const isTrainer=socket.id===session.trainerSocketId||matchesToken(session.trainerToken,trainerToken);
    if(wrongMembership(socket,session,isTrainer?'trainer':'participant'))return callback&&callback({success:false,error:'Leave your current session first.'});
    const participantObj=isTrainer?null:(participantFor(session,socket)||session.participants.find(p=>matchesToken(p.token,participantToken)));
    if(!isTrainer&&!participantObj)return callback&&callback({success:false,error:'Session authentication required.'});
    attachSocket(session,participantObj,socket);
    const participantList = session.participants.map(p => ({
      id: p.id,
      name: p.name,
      phone: p.phone,
      score: p.score,
      rank: p.currentRank,
      connected: p.connected
    }));

    io.to(code).emit('participants_updated', {
      participants: participantList,
      count: session.participants.length
    });

    const analytics = calculateSessionAnalytics(session);
    const currQ = session.questions[session.currentQuestionIndex];

    let answeredCount = 0;
    session.participants.forEach(p => {
      // Completion is calculated below by activity type.
    });

    const payload = {
      success: true,
      isTrainer,...(isTrainer?{inviteToken:session.inviteToken}:{}),
      sessionCode: session.code,
      trainerName: session.trainerName,
      status: session.status,
      currentQuestionIndex: session.currentQuestionIndex,
      questionState: session.questionState,
      timeRemaining: session.timeRemaining,
      timerDuration: session.timerDuration,
      activeDuration: activityDuration(session.questions[session.currentQuestionIndex],session.timerDuration),
      activityUI: {textVisible:session.textVisible||0,thumbs:thumbsState(session)},
      speedBonusEnabled: session.speedBonusEnabled,
      showTopic: session.showTopic !== undefined ? session.showTopic : false,
      totalQuestions: session.questions.length,
      participantsCount: session.participants.length,
      participants: participantList,
      completedQuestions: session.completedQuestions,
      liveAnswerCount: {
        answeredCount: completionCount(session),
        totalParticipants: eligibleCount(session)
      },
      qaQuestions: session.qaQuestions || [],
      liveResults:isTrainer?liveSnapshot(session):undefined,
      wordCloudWords: session.questionState==='revealed'?(session.wordCloudSubmissions?.[session.currentQuestionIndex] || []).map(({text,timestamp})=>({text,timestamp})):[],
      analytics:isTrainer?analytics:session.status==='finished'?{totalQuestions:analytics.totalQuestions,gradedQuestionCount:analytics.gradedQuestionCount,leaderboard:publicLeaderboard(session,participantObj.id)}:undefined
    };

    if (currQ) {
      if (isTrainer) {
        payload.currentQuestion = { index: session.currentQuestionIndex, total: session.questions.length, ...currQ };
      } else {
        payload.currentQuestion = {
          index: session.currentQuestionIndex,
          total: session.questions.length,
          id: currQ.id,
          question: currQ.question,
          options: currQ.options,
          difficulty: currQ.difficulty,
          category: currQ.category,
          ...publicActivity(currQ,session.textVisible)
        };
      }
    }

    if (participantObj) {
      payload.participant = publicParticipant(participantObj);payload.missedSlides=participantObj.missedSlides||[];payload.scorecard=scorecardFor(session,participantObj);
      if(currQ?.type==='brain'){const own=(session.spatialSubmissions?.[session.currentQuestionIndex]||[]).find(e=>e.participantId===participantObj.id);if(own)payload.brainFeedback=personalBrainFeedback(currQ,own.response);}
      payload.isAnswerSubmitted=false;
      if (['pointmap','matching','simulation','research','brain'].includes(currQ?.type)) payload.isAnswerSubmitted=(session.spatialSubmissions?.[session.currentQuestionIndex]||[]).some(c=>c.participantId===participantObj.id);
      if (currQ?.type === 'curve') payload.isAnswerSubmitted = (session.curveSubmissions?.[session.currentQuestionIndex] || []).some(c=>c.participantId===participantObj.id);
      const ans = participantObj.answers[session.currentQuestionIndex];
      if (ans) {
        payload.selectedOption = ans.selectedOption;
        payload.isAnswerSubmitted = true;
        if(session.questionState==='revealed'||session.status==='finished')payload.lastAnswerResult=ans;
      }
    }

    if (session.questionState === 'revealed' && currQ) payload.revealData=revealedState(session,analytics);

    if (callback) callback(payload);
  });

  // Only the currently attached presenter can permanently close their own session.
  // Ordinary leave/disconnect remains non-destructive.
  socket.on('close_session',({sessionCode,trainerToken}={},callback)=>{
    const reply=typeof callback==='function'?callback:()=>{};
    const session=sessions.get(sessionCode);
    if(!session||session.trainerSocketId!==socket.id||!matchesToken(session.trainerToken,trainerToken))return reply({success:false,error:'Session not active or presenter authentication required.'});
    disposeSession(session,'closed',socket.id);reply({success:true});
  });

  // Explicit leave removes membership without a reconnect race. Tokens can restore the same identity.
  socket.on('leave_session',()=>{
    delete socket.data.pilotMembership;
    for(const session of sessions.values()){
      if(session.trainerSocketId===socket.id){session.trainerSocketId=null;socket.leave(session.code);}
      const p=participantFor(session,socket);
      if(p){p.connected=false;p.socketId=null;socket.leave(session.code);io.to(session.code).emit('participants_updated',{participants:session.participants.map(publicParticipant),count:session.participants.length});}
    }
  });
  // Disconnect handler
  socket.on('disconnect', () => {
    sessions.forEach(session => {

      const p = session.participants.find(x => x.socketId === socket.id);
      if (p) {
        p.connected = false;
        io.to(session.code).emit('participants_updated', {
          participants: session.participants.map(item => ({ id: item.id, name: item.name, phone: item.phone, score: item.score, rank: item.currentRank, connected: item.connected })),
          count: session.participants.length
        });
      }
    });
  });
});

// Serve frontend build if dist folder exists
const distPath = path.join(__dirname, '../dist');
if(pilot?.production&&!fs.existsSync(path.join(distPath,'index.html')))throw Error('Frontend build is missing.');
if (fs.existsSync(distPath)) {
  app.use(express.static(distPath,{dotfiles:'deny',index:false}));
  app.get('*', (req, res) => {
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

httpServer.listen(PORT, pilot?.production?'0.0.0.0':'127.0.0.1', () => {
  if(pilot?.production){console.log('Restricted Render pilot started.');return;}
  console.log(`=======================================================`);
  console.log(`  DIGI WARRIORS LOCAL-FIRST QUIZ ENGINE RUNNING!       `);
  console.log(`  Local URL:        http://localhost:${PORT}           `);
  console.log(`  Wi-Fi/LAN Join:   http://${localIp}:${PORT}          `);
  console.log(`=======================================================`);
});
