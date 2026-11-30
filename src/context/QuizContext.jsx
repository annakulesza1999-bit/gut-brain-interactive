import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { socket } from '../services/socket';
import { soundFX } from '../services/soundEffects';
import defaultQuestionsData from '../data/questions.json';
import {readRecovery,saveRecovery,forgetRecovery,pruneRecoveries} from '../participantRecovery.js';

const QuizContext = createContext();
// Isolated rehearsal uses the same components without starting a network session.
export function RehearsalProvider({value,children}){return <QuizContext.Provider value={value}>{children}</QuizContext.Provider>;}
// Storage may be disabled in embedded/private browsers. Never crash the join page.
const tabGet=key=>{try{return sessionStorage.getItem(key);}catch{return null;}};
const tabSet=(key,value)=>{try{sessionStorage.setItem(key,value);}catch{}};
const tabRemove=key=>{try{sessionStorage.removeItem(key);}catch{}};
const tokenKey=(kind,code)=>'gm_session_'+kind+'_'+code;
const memoryTokens=new Map();
const readToken=(kind,code)=>{const key=tokenKey(kind,code);if(memoryTokens.has(key))return memoryTokens.get(key);try{return sessionStorage.getItem(key)||'';}catch{return '';}};
const saveToken=(kind,code,value)=>{const key=tokenKey(kind,code);memoryTokens.set(key,value||'');try{if(value)sessionStorage.setItem(key,value);else sessionStorage.removeItem(key);}catch{}};


// A retry credential is generated before the first join, so loss of the server's
// acknowledgement cannot create a second seat. It stays in the same browser tab.
const joinAttemptFor=code=>{let key=readToken('joinAttempt',code);if(!key){key=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');saveToken('joinAttempt',code,key);}return key;};

// Migrate only a legacy session that has a matching credential in this tab.
function restoreTab(){let role=tabGet('dw_role'),code=tabGet('dw_session_code');try{if(!role){const oldRole=localStorage.getItem('dw_role'),oldCode=localStorage.getItem('dw_session_code');if(['trainer','participant'].includes(oldRole)&&oldCode&&readToken(oldRole,oldCode)){role=oldRole;code=oldCode;}}}catch{}const requested=new URLSearchParams(location.search).get('code');if(!['trainer','participant'].includes(role)||!code||!readToken(role,code)||(requested&&(role!=='participant'||code!==requested)))return {role:null,code:''};return {role,code};}

export function QuizProvider({ children }) {
  const [initialTab]=useState(restoreTab);
  const [role,setRole]=useState(initialTab.role);
  const [trainerName, setTrainerName] = useState(() => tabGet('dw_trainer_name') || '');
  const [participantName, setParticipantName] = useState(() => tabGet('dw_participant_name') || '');
  const [participantPhone, setParticipantPhone] = useState('');
  const [sessionCode,setSessionCode]=useState(initialTab.code);
  
  const [inviteToken,setInviteToken]=useState('');
  const [admission,setAdmission]=useState({closed:false,until:0,serverNow:0});
  const applyAdmission=useCallback(data=>{if(data)setAdmission({...data,receivedAt:Date.now()});},[]);
  const [sessionStatus, setSessionStatus] = useState('ready'); // 'ready' | 'running' | 'paused' | 'finished'
  const [timerDuration, setTimerDuration] = useState(30);
  const [activeDuration,setActiveDuration]=useState(30);
  const [textVisible,setTextVisible]=useState(0);
  const [thumbs,setThumbs]=useState({up:0,down:0});
  const applyActivityUI=useCallback(data=>{setTextVisible(data?.activityUI?.textVisible||0);setThumbs(data?.activityUI?.thumbs||{up:0,down:0});},[]);
  const [speedBonusEnabled, setSpeedBonusEnabled] = useState(true);
  const [showTopic, setShowTopic] = useState(false);
  const [timeRemaining, setTimeRemaining] = useState(30);
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [totalQuestions, setTotalQuestions] = useState(defaultQuestionsData.length);
  const [questionState, setQuestionState] = useState('active'); // 'active' | 'revealed' | 'closed'
  
  const [currentQuestion, setCurrentQuestion] = useState(null);
  const [participants, setParticipants] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [scorecard,setScorecard]=useState([]);
  const [analytics, setAnalytics] = useState(null);
  
  // Real-time Mentimeter-inspired interaction state
  const [reactions, setReactions] = useState([]);
  const [qaQuestions, setQaQuestions] = useState([]);
  const [wordCloudWords, setWordCloudWords] = useState([]);
  
  // Participant-specific state
  const [selectedOption, setSelectedOption] = useState(null);
  const [isAnswerSubmitted, setIsAnswerSubmitted] = useState(false);
  const [answerPending,setAnswerPending]=useState(false);
  const answerAttempt=useRef(null);
  const clearAnswerAttempt=useCallback(()=>{answerAttempt.current=null;setAnswerPending(false);},[]);
  const [lastAnswerResult, setLastAnswerResult] = useState(null);
  const [questionStartTime, setQuestionStartTime] = useState(null);
  
  // Live reveal data
  const [revealData, setRevealData] = useState(null);
  const [brainFeedback,setBrainFeedback]=useState(null);
  const [liveResults,setLiveResults]=useState(null);
  const [liveAnswerCount, setLiveAnswerCount] = useState({ answeredCount: 0, totalParticipants: 0 });
  
  // Server connection info
  const [connected, setConnected] = useState(socket.connected);
  const [serverInfo, setServerInfo] = useState({ ip: 'localhost', joinUrl: window.location.origin });
  const [errorMessage, setErrorMessage] = useState(null);
  const [recoveryNotice,setRecoveryNotice]=useState('');
  useEffect(()=>{pruneRecoveries();},[]);

  // Keep active identity and session metadata isolated to this tab
  useEffect(() => {
    if (role) tabSet('dw_role', role);
    else tabRemove('dw_role');
  }, [role]);

  useEffect(() => {
    if (trainerName) tabSet('dw_trainer_name', trainerName);
    if (participantName) tabSet('dw_participant_name', participantName);
    tabRemove('dw_participant_phone');
    if (sessionCode) tabSet('dw_session_code', sessionCode);
  }, [trainerName, participantName, participantPhone, sessionCode]);

  // Fetch initial server info
  useEffect(() => {
    fetch('/api/info')
      .then(res => res.json())
      .then(data => {
        if (data && data.serverIp) {
          setServerInfo({
            ip: data.serverIp,
            joinUrl: data.joinUrl||window.location.origin,pilot:!!data.pilot
          });
        }
      })
      .catch(() => {
        setServerInfo({
          ip: window.location.hostname,
          joinUrl: window.location.origin
        });
      });
  }, []);

  // Sync Session on Connection & Reload
  const syncStateWithServer = useCallback(() => {
    if (!sessionCode||!role||!socket.connected) return;

    socket.timeout(10000).emit('get_session_state', { sessionCode, trainerToken:role==='trainer'?readToken('trainer',sessionCode):'',participantToken:role==='participant'?readToken('participant',sessionCode):'' }, (err,res) => {
      if(err){setErrorMessage('Could not synchronize the session. Check your internet connection and keep this tab open.');return;}
      if (res && res.success) {
        setErrorMessage(null);clearAnswerAttempt();
        if(res.isTrainer){setInviteToken(res.inviteToken||'');applyAdmission(res.admission);}
        if(res.participant?.name)setParticipantName(res.participant.name);if(Array.isArray(res.scorecard))setScorecard(res.scorecard);
        setSessionStatus(res.status);
        setCurrentQuestionIndex(res.currentQuestionIndex);
        setQuestionState(res.questionState);
        setTimerDuration(res.timerDuration ?? 30);
        setActiveDuration(res.activeDuration ?? res.timerDuration ?? 30);
        applyActivityUI(res);
        setTimeRemaining(res.timeRemaining ?? res.timerDuration);
        setSpeedBonusEnabled(res.speedBonusEnabled);
        setTotalQuestions(res.totalQuestions);
        
        if (res.showTopic !== undefined) {
          setShowTopic(res.showTopic);
        }

        if (res.participants) {
          setParticipants(res.participants);
        }

        if (res.currentQuestion) {
          setCurrentQuestion(res.currentQuestion);
        }

        setLiveResults(res.liveResults?{questionIndex:res.currentQuestionIndex,data:res.liveResults}:null);
        if (res.liveAnswerCount) {
          setLiveAnswerCount(res.liveAnswerCount);
        }

        if (res.analytics) {
          setAnalytics(res.analytics);
          setLeaderboard(res.analytics.leaderboard || []);
        }

        setBrainFeedback(res.brainFeedback??null);
        setRevealData(res.revealData??null);

        setSelectedOption(res.selectedOption??null);
        setIsAnswerSubmitted(!!res.isAnswerSubmitted);

        if (typeof res.isAnswerSubmitted === 'boolean') setIsAnswerSubmitted(res.isAnswerSubmitted);
        setLastAnswerResult(res.lastAnswerResult??null);

        if (res.qaQuestions) {
          setQaQuestions(res.qaQuestions);
        }

        if (res.wordCloudWords) {
          setWordCloudWords(res.wordCloudWords);
        }
      }else if(res?.success===false){setErrorMessage(res.error||'Session expired. Join again.');if(['Session not active','Session authentication required.','Leave your current session first.'].includes(res.error)){if(res.error!=='Leave your current session first.'){saveToken(role,sessionCode,'');if(role==='participant')forgetRecovery(sessionCode);}setRole(null);setSessionCode('');tabRemove('dw_session_code');}}
    });
  }, [sessionCode, role, applyActivityUI, clearAnswerAttempt,applyAdmission]);

  // Listen to Socket events
  useEffect(() => {
    const handleConnect = () => {
      setConnected(true);
      syncStateWithServer();
    };

    const handleDisconnect = () => setConnected(false);

    const handleParticipantsUpdated = ({ participants: pList }) => {
      if (pList) {
        setParticipants(pList);
      }
    };

    const handleQuizStarted = (data) => {
      setAdmission({closed:true,until:0});clearAnswerAttempt();setErrorMessage(null);
      setSessionStatus('running');
      setCurrentQuestionIndex(data.currentQuestionIndex || 0);
      setTotalQuestions(data.totalQuestions || 20);
      setTimerDuration(data.timerDuration ?? 30);
      setActiveDuration(data.activeDuration??data.timerDuration??30);
      setTimeRemaining(data.activeDuration??data.timerDuration??30);
      applyActivityUI(data);
      setQuestionState('active');
      setSelectedOption(null);
      setIsAnswerSubmitted(false);
      setLastAnswerResult(null);
      setRevealData(null);setBrainFeedback(null);setLiveResults(null);
      setQuestionStartTime(Date.now());
      setLiveAnswerCount({answeredCount:0,totalParticipants:0});
      if (data.question) {
        setCurrentQuestion(data.question);
      }
    };

    const handleTimerTick = ({ timeRemaining: tr }) => {
      setTimeRemaining(tr);
      if (tr <= 5 && tr > 0) {
        soundFX.playHurry();
      }
    };

    const handleTrainerQuestion = (data) => {
      setCurrentQuestion(data);
      setQuestionState('active');
      setWordCloudWords([]);
    };

    const handleParticipantQuestion = (data) => {
      setCurrentQuestion(data);
      setQuestionState('active');
      setSelectedOption(null);
      setIsAnswerSubmitted(false);
      setLastAnswerResult(null);
      setQuestionStartTime(Date.now());
      setWordCloudWords([]);
    };

    const handleQuestionChanged = (data) => {
      clearAnswerAttempt();setErrorMessage(null);
      const {currentQuestionIndex:idx,totalQuestions:total}=data;
      setActiveDuration(data.activeDuration??0);setTimeRemaining(data.activeDuration??0);applyActivityUI(data);
      setCurrentQuestionIndex(idx);
      setTotalQuestions(total);
      setQuestionState('active');
      setSelectedOption(null);
      setIsAnswerSubmitted(false);
      setLastAnswerResult(null);
      setRevealData(null);setBrainFeedback(null);setLiveResults(null);
      setLiveAnswerCount({answeredCount:0,totalParticipants:0});
      setWordCloudWords([]);
    };

    const handleLiveResults=payload=>setLiveResults(payload);
    const handleLiveAnswerCount = (data) => {
      setLiveAnswerCount({
        answeredCount: data.answeredCount,
        totalParticipants: data.totalParticipants
      });
    };

    const handlePrivateAnswer=data=>{setLastAnswerResult(data);};
    const handleScorecard=data=>{if(Array.isArray(data))setScorecard(data);};
    const handleAnswerRevealed = (data) => {
      setQuestionState('revealed');
      setRevealData(data);
      soundFX.playCorrect();
      if (data.leaderboard) {
        setLeaderboard(data.leaderboard);
      }
    };

    const handleDisplayLeaderboard = (data) => {
      setLeaderboard(data.leaderboard || []);
      soundFX.playDrumroll();
    };

    const handleQuizPaused = () => {
      setSessionStatus('paused');
    };

    const handleQuizResumed = () => {
      setAdmission({closed:true,until:0});setSessionStatus('running');
    };

    const handleQuizFinished = (data) => {
      clearAnswerAttempt();setAdmission({closed:true,until:0});setSessionStatus('finished');
      setQuestionState('closed');
      soundFX.playFanfare();
      if (data.analytics) setAnalytics(data.analytics);
      if (data.leaderboard) setLeaderboard(data.leaderboard);
    };

    const handleQuizRestarted = (data) => {
      setAdmission({closed:true,until:0});clearAnswerAttempt();setErrorMessage(null);
      setSessionStatus('ready');
      setCurrentQuestionIndex(0);
      setQuestionState('active');
      setSelectedOption(null);
      setIsAnswerSubmitted(false);
      setLastAnswerResult(null);
      setRevealData(null);setBrainFeedback(null);setLiveResults(null);
      setAnalytics(null);
      setLeaderboard([]);setScorecard([]);
      setWordCloudWords([]);
      if (data.participants) {
        setParticipants(data.participants);
      }
    };

    const handleSessionsCleared = (data) => {
      if(data?.sessionCode&&data.sessionCode!==sessionCode)return;
      if(role==='participant'){forgetRecovery(sessionCode);saveToken('participant',sessionCode,'');saveToken('joinAttempt',sessionCode,'');}
      if(role==='trainer')saveToken('trainer',sessionCode,'');
      resetToHome();setErrorMessage(data?.reason==='closed'?'The presenter closed this session. Open a new invitation to join again.':'This session has expired. Ask the presenter for a new invitation.');
    };

    const handleTopicVisibilityChanged = ({ showTopic: st }) => {
      setShowTopic(st);
    };

    const handleReactionReceived = (reaction) => {
      setReactions(prev => [...prev.slice(-40), reaction]);
    };

    const handleQAUpdated = ({ qaQuestions: qa }) => {
      setQaQuestions(qa || []);
    };

    const handleWordCloudUpdated = ({ words }) => {
      setWordCloudWords(words || []);
    };

    const handleThumbs=data=>setThumbs({up:data.up||0,down:data.down||0});
    const handleText=data=>{setTextVisible(data.visibleLines.length);setCurrentQuestion(q=>q?.type==='text'&&q.index===data.questionIndex?{...q,visibleLines:data.visibleLines,textTotal:data.textTotal}:q);};
    socket.on('thumbs_updated',handleThumbs);
    socket.on('text_reveal_updated',handleText);
    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('participants_updated', handleParticipantsUpdated);
    socket.on('quiz_started', handleQuizStarted);
    socket.on('timer_tick', handleTimerTick);
    socket.on('trainer_question', handleTrainerQuestion);
    socket.on('participant_question', handleParticipantQuestion);
    socket.on('question_changed', handleQuestionChanged);
    socket.on('live_answer_count', handleLiveAnswerCount);
    socket.on('live_results',handleLiveResults);
    socket.on('answer_revealed', handleAnswerRevealed);
    socket.on('private_answer_result',handlePrivateAnswer);
    socket.on('scorecard_updated',handleScorecard);
    socket.on('display_leaderboard', handleDisplayLeaderboard);
    socket.on('quiz_paused', handleQuizPaused);
    socket.on('quiz_resumed', handleQuizResumed);
    socket.on('quiz_finished', handleQuizFinished);
    socket.on('quiz_restarted', handleQuizRestarted);
    socket.on('sessions_cleared', handleSessionsCleared);
    socket.on('topic_visibility_changed', handleTopicVisibilityChanged);
    socket.on('reaction_received', handleReactionReceived);
    socket.on('qa_questions_updated', handleQAUpdated);
    socket.on('word_cloud_updated', handleWordCloudUpdated);

    // The transport can connect between the initial render and this effect.
    // Always reconcile the displayed connection status after installing listeners.
    setConnected(socket.connected);
    if (socket.connected) {
      syncStateWithServer();
    }

    return () => {
      socket.off('thumbs_updated',handleThumbs);
      socket.off('text_reveal_updated',handleText);
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('participants_updated', handleParticipantsUpdated);
      socket.off('quiz_started', handleQuizStarted);
      socket.off('timer_tick', handleTimerTick);
      socket.off('trainer_question', handleTrainerQuestion);
      socket.off('participant_question', handleParticipantQuestion);
      socket.off('question_changed', handleQuestionChanged);
      socket.off('live_answer_count', handleLiveAnswerCount);
      socket.off('live_results',handleLiveResults);
      socket.off('answer_revealed', handleAnswerRevealed);
      socket.off('private_answer_result',handlePrivateAnswer);
      socket.off('scorecard_updated',handleScorecard);
      socket.off('display_leaderboard', handleDisplayLeaderboard);
      socket.off('quiz_paused', handleQuizPaused);
      socket.off('quiz_resumed', handleQuizResumed);
      socket.off('quiz_finished', handleQuizFinished);
      socket.off('quiz_restarted', handleQuizRestarted);
      socket.off('sessions_cleared', handleSessionsCleared);
      socket.off('topic_visibility_changed', handleTopicVisibilityChanged);
      socket.off('reaction_received', handleReactionReceived);
      socket.off('qa_questions_updated', handleQAUpdated);
      socket.off('word_cloud_updated', handleWordCloudUpdated);
    };
  }, [sessionCode, role, syncStateWithServer, clearAnswerAttempt]);

  // Actions
  const createSession = useCallback(({ name, timer, speedBonus, showTopic, customQuestions,presenterSecret }, callback) => {
    setErrorMessage(null);
    setTrainerName(name);
    setTimerDuration(timer);
    setSpeedBonusEnabled(speedBonus);
    setShowTopic(showTopic !== undefined ? showTopic : false);

    socket.emit('create_session', {
      trainerName: name,
      timerDuration: timer,
      speedBonusEnabled: speedBonus,
      showTopic: showTopic !== undefined ? showTopic : false,
      customQuestions,presenterSecret
    }, (res) => {
      if (res && res.success) {
        saveToken('trainer',res.sessionCode,res.trainerToken);setInviteToken(res.inviteToken||'');applyAdmission(res.admission);if(res.joinUrl)setServerInfo({ip:new URL(res.joinUrl).host,joinUrl:res.joinUrl,pilot:!!res.inviteToken});
        setSessionCode(res.sessionCode);
        setRole('trainer');
        setParticipants([]);
        if (callback) callback(res);
      } else {
        setErrorMessage(res?.error || 'Failed to create session');
        if(callback)callback(res);
      }
    });
  }, []);

  const reconnectTrainer = useCallback(({ code, name }, callback) => {
    setErrorMessage(null);
    const cleanCode = (code || '').toUpperCase().trim();
    const cleanName = (name || '').trim();

    socket.emit('reconnect_trainer', {
      sessionCode: cleanCode,
      trainerName: cleanName,trainerToken:readToken('trainer',cleanCode)
    }, (res) => {
      if (res && res.success) {
        setInviteToken(res.inviteToken||'');applyAdmission(res.admission);setSessionCode(cleanCode);
        setTrainerName(res.trainerName || cleanName);
        setRole('trainer');
        setSessionStatus(res.status || 'ready');
        setCurrentQuestionIndex(res.currentQuestionIndex || 0);
        setQuestionState(res.questionState || 'active');
        setTimerDuration(res.timerDuration ?? 30);
        setActiveDuration(res.activeDuration ?? res.timerDuration ?? 30);
        applyActivityUI(res);
        setTimeRemaining(res.timeRemaining ?? 30);
        setSpeedBonusEnabled(res.speedBonusEnabled !== undefined ? res.speedBonusEnabled : true);
        setShowTopic(res.showTopic !== undefined ? res.showTopic : false);
        setTotalQuestions(res.totalQuestions || 20);
        if (res.participants) setParticipants(res.participants);
        if (res.currentQuestion) setCurrentQuestion(res.currentQuestion);
        setLiveResults(res.liveResults?{questionIndex:res.currentQuestionIndex,data:res.liveResults}:null);
        if (res.liveAnswerCount) setLiveAnswerCount(res.liveAnswerCount);
        if (res.revealData) setRevealData(res.revealData);
        if (res.analytics) {
          setAnalytics(res.analytics);
          setLeaderboard(res.analytics.leaderboard || []);
        }
        if (callback) callback(res);
      } else {
        setErrorMessage(res?.error || 'Unable to reconnect to session');
        if (callback) callback(res);
      }
    });
  }, []);

  const toggleTopicVisibility = useCallback(() => {
    if (!sessionCode) return;
    socket.emit('toggle_topic_visibility', { sessionCode });
  }, [sessionCode]);

  const joinSession = useCallback(({ code, name, phone,inviteToken,remember=false,resumeSaved=false }, callback) => {
    setErrorMessage(null);
    const cleanCode = (code || '').toUpperCase().trim();
    const cleanName = (name || '').trim();
    const cleanPhone = (phone || '').replace(/\D/g, '').trim();

    if(!socket.connected||navigator.onLine===false){
      const res={success:false,error:'Not connected yet. Check your internet connection, then try Join session again.'};
      setErrorMessage(res.error);callback?.(res);return;
    }
    const saved=resumeSaved?readRecovery(cleanCode):null;
    if(resumeSaved&&!saved){const res={success:false,error:'No valid saved participation. Open your original invitation to join.'};setErrorMessage(res.error);callback?.(res);return;}
    let joinAttemptToken;try{joinAttemptToken=joinAttemptFor(cleanCode);}catch{const res={success:false,error:'This browser cannot create a secure participation credential. Open the invitation in Safari, Chrome or Firefox.'};setErrorMessage(res.error);callback?.(res);return;}
    socket.timeout(12000).emit('join_session', {
      sessionCode: cleanCode,
      nickname:cleanName||undefined,inviteToken,joinAttemptToken,
      participantToken:saved?.token||readToken('participant',cleanCode)
    }, (err,res) => {
      if(err){const failed={success:false,error:'The server did not respond. Keep this tab open, check your connection and try again.'};setErrorMessage(failed.error);callback?.(failed);return;}
      if (res && res.success) {
        setSessionCode(cleanCode);
        saveToken('participant',cleanCode,res.participantToken);saveToken('joinAttempt',cleanCode,'');
        setRecoveryNotice('');if(remember||resumeSaved){if(!saveRecovery(cleanCode,res.participantToken,res.sessionExpiresAt))setRecoveryNotice('This browser could not save participation for reopening. Keep this tab open.');}
        setParticipantName(res.participant?.name||'Participant');setScorecard(res.scorecard||[]);
        setParticipantPhone('');
        setRole('participant');setInviteToken('');
        if(location.hash)history.replaceState(null,'',location.pathname+location.search);
        setSessionStatus(res.sessionStatus || 'ready');
        setTimerDuration(res.timerDuration??30);setActiveDuration(res.activeDuration??res.timerDuration??30);setTimeRemaining(res.timeRemaining??0);applyActivityUI(res);
        setTotalQuestions(res.totalQuestions || 20);
        setCurrentQuestionIndex(res.currentQuestionIndex || 0);
        setQuestionState(res.questionState || 'active');
        if (res.participants) setParticipants(res.participants);
        if (res.currentQuestion) setCurrentQuestion(res.currentQuestion);
        if (typeof res.isAnswerSubmitted === 'boolean') setIsAnswerSubmitted(res.isAnswerSubmitted);
        setSelectedOption(res.selectedOption??null);
        if (callback) callback(res);
      } else {
        if(['This saved participation has expired. Join again.','Invitation invalid or expired.','Session not found.'].includes(res?.error)){saveToken('participant',cleanCode,'');if(resumeSaved)forgetRecovery(cleanCode);}
        setErrorMessage(res?.error || 'Unable to join session');
        if (callback) callback(res);
      }
    });
  }, []);

  const startQuiz = useCallback(() => {
    if (!sessionCode) return;
    socket.emit('start_quiz', { sessionCode });
  }, [sessionCode]);

  const submitAnswer = useCallback((optionIndex) => {
    if(isAnswerSubmitted||answerAttempt.current||questionState!=='active'||sessionStatus!=='running')return;
    if(!socket.connected||navigator.onLine===false){setErrorMessage('Not connected. Reconnect before submitting your answer.');return;}
    const attempt={questionIndex:currentQuestionIndex};
    answerAttempt.current=attempt;setAnswerPending(true);setErrorMessage(null);
    const responseTimeMs=questionStartTime?Date.now()-questionStartTime:0;
    socket.timeout(8000).emit('submit_answer',{sessionCode,questionIndex:currentQuestionIndex,selectedOption:optionIndex,responseTimeMs},(err,res)=>{
      if(answerAttempt.current!==attempt)return;
      clearAnswerAttempt();
      if(!err&&res?.success){setSelectedOption(res.selectedOption??optionIndex);setIsAnswerSubmitted(true);return;}
      setErrorMessage(err?'Submission could not be confirmed. Checking the server; wait for confirmation or retry.':res?.error||'Could not submit answer.');
      if(socket.connected)syncStateWithServer();
    });
  },[isAnswerSubmitted,questionState,sessionStatus,sessionCode,currentQuestionIndex,questionStartTime,clearAnswerAttempt,syncStateWithServer]);

  const revealAnswer = useCallback(() => {
    if (!sessionCode) return;
    socket.emit('reveal_answer', { sessionCode });
  }, [sessionCode]);

  const showLeaderboard = useCallback(() => {
    if (!sessionCode) return;
    socket.emit('show_leaderboard', { sessionCode });
  }, [sessionCode]);

  const nextQuestion = useCallback((advance=false) => {
    if (!sessionCode) return;
    socket.emit('next_question', { sessionCode,advance:advance===true });
  }, [sessionCode]);

  const jumpToQuestion = useCallback((qIndex) => {
    if (!sessionCode) return;
    socket.emit('jump_to_question', { sessionCode, questionIndex: qIndex });
  }, [sessionCode]);

  const pauseQuiz = useCallback(() => {
    if (!sessionCode) return;
    socket.emit('pause_quiz', { sessionCode });
  }, [sessionCode]);

  const resumeQuiz = useCallback(() => {
    if (!sessionCode) return;
    socket.emit('resume_quiz', { sessionCode });
  }, [sessionCode]);

  const restartQuiz = useCallback(() => {
    if (!sessionCode) return;
    socket.emit('restart_quiz', { sessionCode });
  }, [sessionCode]);

  const resetToHome = useCallback(() => {
    clearAnswerAttempt();setErrorMessage(null);setRecoveryNotice('');setAdmission({closed:false,until:0});
    setRole(null);
    setTrainerName('');
    setParticipantName('');
    setParticipantPhone('');
    if(socket.connected)socket.emit('leave_session');
    setSessionCode('');
    setSessionStatus('ready');
    setCurrentQuestion(null);
    setParticipants([]);
    setLeaderboard([]);setScorecard([]);
    setAnalytics(null);
    setSelectedOption(null);
    setIsAnswerSubmitted(false);
    setLastAnswerResult(null);
    setRevealData(null);setBrainFeedback(null);setLiveResults(null);
    tabRemove('dw_role');
    tabRemove('dw_trainer_name');
    tabRemove('dw_participant_name');
    tabRemove('dw_participant_phone');
    tabRemove('dw_session_code');
  }, [clearAnswerAttempt]);

  const closeSession=useCallback(()=>new Promise(resolve=>{
    if(role!=='trainer'||!sessionCode||!socket.connected)return resolve({success:false,error:'Reconnect to the session before closing it.'});
    socket.timeout(10000).emit('close_session',{sessionCode,trainerToken:readToken('trainer',sessionCode)},(err,res)=>{
      if(err){syncStateWithServer();return resolve({success:false,error:'Closure was not confirmed. Check the connection before trying again.'});}
      if(!res?.success)return resolve(res||{success:false,error:'Could not close the session.'});
      saveToken('trainer',sessionCode,'');resetToHome();resolve({success:true});
    });
  }),[role,sessionCode,resetToHome,syncStateWithServer]);

  const changeAdmission=useCallback(open=>new Promise(resolve=>{
    if(role!=='trainer'||!sessionCode||!socket.connected)return resolve({success:false,error:'Reconnect to the session before changing admission.'});
    socket.timeout(8000).emit('set_admission',{sessionCode,trainerToken:readToken('trainer',sessionCode),open},(err,res)=>{
      if(err){syncStateWithServer();return resolve({success:false,error:'Admission change not confirmed. Check the connection.'});}
      if(res?.success)applyAdmission(res.admission);
      resolve(res||{success:false,error:'Could not change admission.'});
    });
  }),[role,sessionCode,applyAdmission,syncStateWithServer]);

  const sendReaction = useCallback((emoji) => {
    if (!sessionCode || !emoji) return;
    socket.emit('send_reaction', {
      sessionCode,
      emoji,
      senderName: participantName || trainerName || 'Anonymous'
    });
  }, [sessionCode, participantName, trainerName]);

  const submitQAQuestion = useCallback((text) => {
    return new Promise((resolve) => {
      if (!sessionCode || !text || !socket.connected || navigator.onLine===false) return resolve(false);
      socket.timeout(8000).emit('submit_qa_question', {
        sessionCode,
        text,
        authorName: participantName || trainerName || 'Anonymous',
        authorPhone: participantPhone || ''
      }, (err,res) => {
        resolve(!err&&!!res?.success);
      });
    });
  }, [sessionCode, participantName, participantPhone, trainerName]);

  const upvoteQAQuestion = useCallback((questionId) => {
    if (!sessionCode || !questionId) return;
    socket.emit('upvote_qa_question', {
      sessionCode,
      questionId,
      userPhone: participantPhone || ''
    });
  }, [sessionCode, participantPhone]);

  const toggleQAAnswered = useCallback((questionId) => {
    if (!sessionCode || !questionId) return;
    socket.emit('toggle_qa_answered', {
      sessionCode,
      questionId
    });
  }, [sessionCode]);

  const submitWordCloud = useCallback((word) => {
    return new Promise((resolve) => {
      if (!sessionCode || !word || !socket.connected || navigator.onLine===false) return resolve(false);
      socket.timeout(8000).emit('submit_word_cloud', {
        sessionCode,
        word,
        questionIndex: currentQuestionIndex,
        participantPhone: participantPhone || ''
      }, (err,res) => {
        resolve(!err&&!!res?.success);
      });
    });
  }, [sessionCode, currentQuestionIndex, participantPhone]);

  // One acknowledgement can affect only its original activity, including
  // after a jump back to the same slide. The server remains the source of truth.
  const submitActivity=useCallback((event,payload)=>new Promise(resolve=>{
    if(isAnswerSubmitted||answerAttempt.current||questionState!=='active'||sessionStatus!=='running'||!sessionCode||!socket.connected||navigator.onLine===false)return resolve({success:false,error:'Activity unavailable. Check your connection.'});
    const attempt={questionIndex:currentQuestionIndex};
    answerAttempt.current=attempt;setAnswerPending(true);
    socket.timeout(8000).emit(event,{sessionCode,questionIndex:currentQuestionIndex,...payload},(err,res)=>{
      if(answerAttempt.current!==attempt)return resolve({success:false,error:'Activity changed or resynchronized.'});
      clearAnswerAttempt();
      if(!err&&res?.success){setIsAnswerSubmitted(true);if(res.brainFeedback)setBrainFeedback(res.brainFeedback);return resolve(res);}
      if(socket.connected)syncStateWithServer();
      resolve({success:false,error:err?'Submission not confirmed. Checking the server.':res?.error||'Submission failed.'});
    });
  }),[isAnswerSubmitted,questionState,sessionStatus,sessionCode,currentQuestionIndex,clearAnswerAttempt,syncStateWithServer]);
  const submitSpatial=useCallback(response=>submitActivity('submit_spatial',{response}),[submitActivity]);
  const submitCurve=useCallback(points=>submitActivity('submit_curve',{points}),[submitActivity]);

  const clearDatabase = useCallback(async () => {
    try {
      await fetch('/api/reset', { method: 'POST' });
      resetToHome();
    } catch (e) {
      console.error('Failed to clear database:', e);
    }
  }, [resetToHome]);

  return (
    <QuizContext.Provider value={{
      role,
      setRole,
      trainerName,
      participantName,
      setParticipantName,
      participantPhone,
      setParticipantPhone,
      sessionCode,
      sessionStatus,
      timerDuration,
      activeDuration,textVisible,thumbs,
      resetThumbs:()=>socket.emit('reset_thumbs',{sessionCode}),
      revealTextLine:()=>socket.emit('reveal_text_line',{sessionCode,questionIndex:currentQuestionIndex}),
      speedBonusEnabled,
      showTopic,
      setShowTopic,
      timeRemaining,
      currentQuestionIndex,
      totalQuestions,
      questionState,
      currentQuestion,
      participants,
      leaderboard,
      scorecard,
      analytics,
      reactions,
      qaQuestions,
      wordCloudWords,
      selectedOption,
      isAnswerSubmitted,answerPending,
      lastAnswerResult,
      revealData,liveResults,brainFeedback,
      liveAnswerCount,
      connected,
      serverInfo,inviteToken,admission,changeAdmission,
      errorMessage,recoveryNotice,
      setErrorMessage,
      createSession,
      reconnectTrainer,
      joinSession,
      startQuiz,
      submitAnswer,
      revealAnswer,
      showLeaderboard,
      nextQuestion,
      jumpToQuestion,
      pauseQuiz,
      resumeQuiz,
      restartQuiz,
      toggleTopicVisibility,
      sendReaction,
      submitQAQuestion,
      upvoteQAQuestion,
      toggleQAAnswered,
      submitWordCloud,
      submitCurve,submitSpatial,
      resetToHome,closeSession,
      clearDatabase
    }}>
      {children}
    </QuizContext.Provider>
  );
}

export function useQuiz() {
  const ctx = useContext(QuizContext);
  if (!ctx) throw new Error('useQuiz must be used within a QuizProvider');
  return ctx;
}
