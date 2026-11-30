import React, { useState, useEffect } from 'react';
import { useQuiz } from '../../context/QuizContext';
import { Presentation, Clock, Zap, ArrowLeft, ArrowRight, Upload, CheckCircle2, FileText, AlertCircle, Tag, UserCheck, RefreshCw, Radio, Edit3, X } from 'lucide-react';
import defaultQuestions from '../../data/questions.json';
import QuestionEditorModal from '../trainer/QuestionEditorModal';
import usePresentationLibrary from '../trainer/usePresentationLibrary';
import PresentationLibrary from '../trainer/PresentationLibrary';
import {launchProblem,blankSlide} from '../../presentations.js';

export default function TrainerLogin({ onBack }) {
  const { createSession, reconnectTrainer, errorMessage,serverInfo } = useQuiz();
  const [presenterSecret,setPresenterSecret]=useState('');
  const [name, setName] = useState(() => {try{return sessionStorage.getItem('dw_trainer_name')||'';}catch{return '';}});
  const library=usePresentationLibrary();
  const [fallbackSettings,setFallbackSettings]=useState({timerDuration:30,speedBonus:false,showTopic:false});
  const settings=library.active?.content.settings||fallbackSettings;
  const {timerDuration,speedBonus,showTopic}=settings;
  const updateSetting=(key,value)=>{const next={...settings,[key]:value};if(library.active)library.update({settings:next});else setFallbackSettings(next);};
  const setTimerDuration=v=>updateSetting('timerDuration',v),setSpeedBonus=v=>updateSetting('speedBonus',v),setShowTopic=v=>updateSetting('showTopic',v);
  const customQuestions=library.active?.content.questions||null;
  const customFileName=library.active?.content.title||'';
  const [fileError, setFileError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isEditorOpen, setIsEditorOpen] = useState(false);

  // Saved Trainers & Active Sessions
  const [savedTrainers, setSavedTrainers] = useState([]);
  const [activeSessions, setActiveSessions] = useState([]);
  const [isLoadingMeta, setIsLoadingMeta] = useState(true);
  const [reconnectingCode, setReconnectingCode] = useState(null);

  useEffect(() => {
    let isMounted = true;
    Promise.all([
      fetch('/api/trainers').then(r => r.json()).catch(() => ({ trainers: [] })),
      fetch('/api/active-sessions').then(r => r.json()).catch(() => ({ sessions: [] }))
    ]).then(([trainersData, sessionsData]) => {
      if (!isMounted) return;
      if (trainersData && trainersData.trainers) {
        setSavedTrainers(trainersData.trainers);
        if (!name && trainersData.trainers.length > 0) {
          setName(trainersData.trainers[0].name);
        }
      }
      if (sessionsData && sessionsData.sessions) {
        setActiveSessions(sessionsData.sessions);
      }
      setIsLoadingMeta(false);
    });

    return () => { isMounted = false; };
  }, []);

  const timerOptions = [
    { label: '15 sec', value: 15 },
    { label: '30 sec (Default)', value: 30 },
    { label: '45 sec', value: 45 },
    { label: '60 sec', value: 60 },
    { label: 'No timer', value: 0 },
  ];

  const handleReconnectSession = async (session) => {
    if(library.busy||!await library.flush())return;
    setReconnectingCode(session.code);
    reconnectTrainer({
      code: session.code,
      name: name || session.trainerName
    }, () => {
      setReconnectingCode(null);
    });
  };

  const handleDeleteTrainer = async (e, trainer) => {
    e.stopPropagation();
    try {
      const res = await fetch(`/api/trainers/${encodeURIComponent(trainer.id || trainer.name)}`, { method: 'DELETE' });
      const data = await res.json();
      if (data && data.trainers) {
        setSavedTrainers(data.trainers);
        if (name.trim().toLowerCase() === trainer.name.toLowerCase()) {
          setName(data.trainers.length > 0 ? data.trainers[0].name : '');
        }
      }
    } catch (err) {
      console.error('Failed to delete trainer profile:', err);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim()||library.busy||isSubmitting) return;
    if(library.active){const problem=launchProblem(library.active.content);if(problem){setFileError(problem);return;}if(!await library.flush(true,'Before presenting')){setFileError('Could not save your presentation. Download a backup before continuing.');return;}}
    setFileError('');
    setIsSubmitting(true);
    createSession({
      name: name.trim(),
      timer: timerDuration,
      speedBonus,
      showTopic,
      customQuestions,presenterSecret
    }, (result) => {
      if(result?.success)setPresenterSecret('');
      setIsSubmitting(false);
    });
  };

  const questionCount = customQuestions ? customQuestions.length : defaultQuestions.length;

  return (
    <div className="max-w-xl mx-auto px-4 py-8 sm:py-14 animate-fade-in">
      
      {/* Back Button */}
      <button
        onClick={async()=>{if(!library.busy&&await library.flush())onBack();}}
        className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white mb-6 transition-colors"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Back to role selection</span>
      </button>

      {/* Active Session Detected Card */}
      {activeSessions.length > 0 && (
        <div className="mb-6 p-5 rounded-2xl bg-gradient-to-r from-blue-950/60 to-indigo-950/60 border border-blue-500/40 shadow-xl shadow-blue-500/10">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-blue-400 mb-3">
            <Radio className="w-4 h-4 text-emerald-400 animate-pulse" />
            <span>Active Session Running on Server</span>
          </div>

          {activeSessions.map((sess) => (
            <div key={sess.code} className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl bg-slate-900/80 border border-slate-800">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <span className="font-mono text-base font-black text-white px-2.5 py-0.5 rounded bg-blue-600/30 border border-blue-500/40 text-blue-300">
                    {sess.code}
                  </span>
                  <span className="text-xs text-slate-300 font-semibold">
                    Hosted by {sess.trainerName}
                  </span>
                </div>
                <div className="text-[11px] text-slate-400 flex items-center gap-3">
                  <span>👥 {sess.participantsCount} enrolled</span>
                  <span>•</span>
                  <span>📋 Q {sess.currentQuestionIndex + 1}/{sess.totalQuestions}</span>
                  <span>•</span>
                  <span className="capitalize text-emerald-400 font-medium">Status: {sess.status}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => handleReconnectSession(sess)}
                disabled={reconnectingCode === sess.code}
                className="flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-md shadow-emerald-500/20 transition-all flex-shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${reconnectingCode === sess.code ? 'animate-spin' : ''}`} />
                <span>{reconnectingCode === sess.code ? 'Resuming...' : 'Resume Session'}</span>
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Card Container */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-2xl">
        
        {/* Header */}
        <div className="flex items-center gap-3 mb-6">
          <div className="w-12 h-12 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400">
            <Presentation className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-xl sm:text-2xl font-black text-slate-100">
              Trainer Setup
            </h2>
            <p className="text-xs text-slate-400">
              Select or enter your profile to configure and launch a live quiz.
            </p>
          </div>
        </div>

        {/* Global Error Banner */}
        {errorMessage && (
          <div className="mb-6 p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-6">
          
          {/* Saved Trainer Profile Quick Select */}
          {savedTrainers.length > 0 && (
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2 flex items-center gap-1.5">
                <UserCheck className="w-3.5 h-3.5 text-blue-400" />
                <span>Saved Trainer Profiles (Click to Select)</span>
              </label>
              <div className="flex items-center gap-2 flex-wrap">
                {savedTrainers.map((t) => (
                  <div
                    key={t.id || t.name}
                    onClick={() => setName(t.name)}
                    className={`group cursor-pointer px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all flex items-center gap-1.5 select-none ${
                      name.trim().toLowerCase() === t.name.toLowerCase()
                        ? 'bg-blue-600/30 text-blue-300 border-blue-500/60 ring-1 ring-blue-500/50 shadow-md shadow-blue-500/10'
                        : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700 hover:text-white'
                    }`}
                  >
                    <span>👤</span>
                    <span>{t.name}</span>
                    {t.totalSessions > 1 && (
                      <span className="text-[10px] opacity-70 bg-slate-800 px-1.5 py-0.2 rounded font-mono">
                        {t.totalSessions} sessions
                      </span>
                    )}
                    <button
                      type="button"
                      title="Remove profile"
                      onClick={(e) => handleDeleteTrainer(e, t)}
                      className="ml-1 text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 p-0.5 rounded transition-all opacity-70 group-hover:opacity-100"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Trainer Name Input */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-300 mb-2">
              Trainer Name
            </label>
            <input
              type="text"
              required
              autoFocus={!name}
              aria-label="Presenter name"
              placeholder="Presenter name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-4 py-3 rounded-xl bg-slate-950 border border-slate-700 text-slate-100 placeholder-slate-500 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 text-sm font-medium transition-all"
            />
          </div>

          {serverInfo?.pilot&&<label className="block text-sm">Presenter access secret<input required type="password" autoComplete="off" value={presenterSecret} onChange={e=>setPresenterSecret(e.target.value)} className="block w-full mt-1 p-3 rounded-xl border border-slate-700 bg-slate-950"/></label>}
          {/* Question Timer Configuration */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-blue-400" />
                <span>Question Timer</span>
              </label>
              <span className="text-[11px] text-slate-400">Default: 30s</span>
            </div>
            
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {timerOptions.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setTimerDuration(opt.value)}
                  className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-all text-center ${
                    timerDuration === opt.value
                      ? 'bg-blue-600 text-white border-blue-500 shadow-md shadow-blue-500/20'
                      : 'bg-slate-950/60 text-slate-300 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <label className="block text-sm">Custom session countdown (seconds, 0 = off)<input type="number" min="0" max="3600" value={timerDuration} onChange={ev=>setTimerDuration(Math.max(0,Math.min(3600,Number(ev.target.value)||0)))} className="block w-full mt-1 p-2 rounded-lg border border-slate-700 bg-slate-950"/></label>
          {/* Speed Scoring Toggle */}
          <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400">
                <Zap className="w-4 h-4" />
              </div>
              <div>
                <div className="text-xs font-bold text-slate-100">Speed Bonus Scoring</div>
                <div className="text-[11px] text-slate-400">
                  Awards up to +50 bonus points for faster correct responses
                </div>
              </div>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={speedBonus}
                onChange={(e) => setSpeedBonus(e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-slate-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-blue-600"></div>
            </label>
          </div>

          {/* Show Topic / Category Toggle */}
          <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400">
                <Tag className="w-4 h-4" />
              </div>
              <div>
                <div className="text-xs font-bold text-slate-100">Show Topic / Category on Questions</div>
                <div className="text-[11px] text-slate-400">
                  {showTopic ? 'Topic badges visible on screen' : 'Hidden by default to avoid giving category hints'}
                </div>
              </div>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={showTopic}
                onChange={(e) => setShowTopic(e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-slate-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-blue-600"></div>
            </label>
          </div>

          <PresentationLibrary library={library} onEdit={()=>setIsEditorOpen(true)}/>
          {fileError&&<p role="alert" className="text-xs text-rose-700">{fileError}</p>}
          {!library.active&&<p className="text-xs text-slate-400">Create or import a presentation to begin editing. Without one, the original sample questions are used.</p>}

          {/* Submit Button */}
          <button
            type="submit"
            disabled={!name.trim() || isSubmitting || library.busy}
            className="w-full flex items-center justify-center gap-2 py-3.5 px-6 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:bg-slate-800 disabled:text-slate-500 text-white font-bold text-sm shadow-lg shadow-blue-500/25 transition-all duration-200"
          >
            <span>{isSubmitting ? 'Creating Session...' : 'Continue to Trainer Dashboard'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>

        </form>

      </div>

      {/* Visual Question Editor Modal */}
      {isEditorOpen && (
        <QuestionEditorModal
          isOpen={isEditorOpen}
          onClose={() => setIsEditorOpen(false)}
          initialQuestions={customQuestions || [blankSlide()]}
          onChangeQuestions={questions=>library.update({questions})}
          saveStatus={library.status}
          saveError={library.error}
          onExportPresentation={library.exportFile}
          onSaveQuestions={async questions=>{library.update({questions});return library.flush(true,'Editor saved');}}
        />
      )}

    </div>
  );
}
