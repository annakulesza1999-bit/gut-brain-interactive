import React, { useState, useEffect } from 'react';
import { QuizProvider, useQuiz } from './context/QuizContext';
import {useSlideScrollReset} from './useSlideScrollReset.js';
import Header from './components/common/Header';
import RoleSelection from './components/auth/RoleSelection';
import TrainerLogin from './components/auth/TrainerLogin';
import ParticipantLogin from './components/auth/ParticipantLogin';
import TrainerDashboard from './components/trainer/TrainerDashboard';
import TrainerLiveQuestion from './components/trainer/TrainerLiveQuestion';
import TrainerFinalResults from './components/trainer/TrainerFinalResults';
import TrainerRemote from './components/trainer/TrainerRemote';
import ParticipantWaitingRoom from './components/participant/ParticipantWaitingRoom';
import ParticipantQuestionScreen from './components/participant/ParticipantQuestionScreen';
import ParticipantResultScreen from './components/participant/ParticipantResultScreen';
import ParticipantFinalScreen from './components/participant/ParticipantFinalScreen';

function MainApp() {
  const { role, setRole, sessionStatus, questionState, sessionCode, setSessionCode,currentQuestionIndex,connected,recoveryNotice } = useQuiz();
  useSlideScrollReset(role==='participant'&&(sessionStatus==='running'||sessionStatus==='paused'),sessionCode+':'+currentQuestionIndex);
  const [selectedRolePrompt, setSelectedRolePrompt] = useState(()=>new URLSearchParams(location.search).has('code')?'participant':null); // 'trainer' | 'participant' | 'remote' | null

  // Check URL parameters for remote mode
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const paramRole = params.get('role');
    const paramSession = params.get('session');

    if (paramRole === 'remote') {
      setRole('remote');
      if (paramSession) {
        setSessionCode(paramSession);
      }
    }
  }, [setRole, setSessionCode]);

  // Flow 0: Remote Mode (Mentimote)
  if (role === 'remote') {
    return <main className="p-8 max-w-lg mx-auto"><h1>Remote control unavailable in local preview</h1><p>Use the presenter screen until secure device pairing is implemented.</p><button className="underline mt-4" onClick={()=>{setRole(null);setSessionCode('');window.history.replaceState(null,'',window.location.pathname);}}>Return to studio</button></main>;
  }

  // Flow 1: No role selected or not authenticated yet
  if (!role) {
    if (selectedRolePrompt === 'trainer') {
      return (
        <div className="gm-app-shell min-h-screen flex flex-col bg-slate-950 text-slate-100">
          <Header />
          <main className="gm-auth-main flex-1 flex items-center justify-center p-4">
            <TrainerLogin onBack={() => setSelectedRolePrompt(null)} />
          </main>
        </div>
      );
    }

    if (selectedRolePrompt === 'participant') {
      return (
        <div className="gm-app-shell min-h-screen flex flex-col bg-slate-950 text-slate-100">
          <Header />
          <main className="gm-auth-main flex-1 flex items-center justify-center p-4">
            <ParticipantLogin onBack={() => setSelectedRolePrompt(null)} />
          </main>
        </div>
      );
    }

    return (
      <div className="gm-app-shell min-h-screen flex flex-col bg-slate-950 text-slate-100">
        <Header />
        <main className="gm-auth-main flex-1 flex items-center justify-center p-4">
          <RoleSelection onSelectRole={(r) => setSelectedRolePrompt(r)} />
        </main>
      </div>
    );
  }

  // Flow 2: Trainer Experience
  if (role === 'trainer') {
    return (
      <div className="gm-app-shell min-h-screen flex flex-col bg-slate-950 text-slate-100">
        <Header />
        <main className="flex-1 p-4 sm:p-6 lg:p-8">
          {sessionStatus === 'ready' && <TrainerDashboard />}
          {(sessionStatus === 'running' || sessionStatus === 'paused') && <TrainerLiveQuestion />}
          {sessionStatus === 'finished' && <TrainerFinalResults />}
        </main>
      </div>
    );
  }

  // Flow 3: Participant Experience
  if (role === 'participant') {
    return (
      <div className="gm-live-participant min-h-screen flex flex-col bg-slate-950 text-slate-100">
        <Header />
        <main className="flex-1 p-4 sm:p-6 gm-participant-content">
          {recoveryNotice&&<p role="status" className="mx-3 my-2 p-3 border rounded-lg text-sm">{recoveryNotice}</p>}
          {!connected&&<p role="alert" className="mx-3 my-2 p-3 border rounded-lg bg-amber-50 text-amber-900 text-sm">Connection interrupted. Keep this browser tab open and check Wi-Fi or mobile data. Your saved participation will reconnect automatically when the server is available.</p>}
          {sessionStatus === 'ready' && <ParticipantWaitingRoom />}
          
          {(sessionStatus === 'running' || sessionStatus === 'paused') && (
            <>
              {questionState === 'active' && <ParticipantQuestionScreen />}
              {(questionState === 'revealed' || questionState === 'closed') && <ParticipantResultScreen />}
            </>
          )}

          {sessionStatus === 'finished' && <ParticipantFinalScreen />}
        </main>
      </div>
    );
  }

  return null;
}

export default function App() {
  return (
    <QuizProvider>
      <MainApp />
    </QuizProvider>
  );
}
