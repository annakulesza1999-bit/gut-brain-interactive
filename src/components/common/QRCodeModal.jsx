import React, { useState,useEffect } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { useQuiz } from '../../context/QuizContext';
import { X, Copy, Check, Smartphone, Wifi, ExternalLink } from 'lucide-react';

export default function QRCodeModal({ onClose }) {
  const { sessionCode, serverInfo,inviteToken,role,sessionStatus,connected,admission,changeAdmission } = useQuiz();
  const [now,setNow]=useState(Date.now()),[changing,setChanging]=useState(false),[admissionError,setAdmissionError]=useState('');
  useEffect(()=>{const id=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(id);},[]);
  const serverNow=(admission?.serverNow||0)+Math.max(0,now-(admission?.receivedAt||now));
  const remaining=Math.max(0,Math.ceil(((admission?.until||0)-serverNow)/1000));
  const windowAllowed=sessionStatus==='paused'||(sessionStatus==='ready'&&admission?.closed);
  const open=remaining>0&&windowAllowed;
  const initialOpen=sessionStatus==='ready'&&!admission?.closed;
  const updateAdmission=async()=>{if(changing||!connected||!changeAdmission)return;setChanging(true);setAdmissionError('');try{const result=await changeAdmission(!open);if(!result.success)setAdmissionError(result.error);}finally{setChanging(false);}};
  const [copied, setCopied] = useState(false);
  const [copyError,setCopyError]=useState(false);

  // Direct join URL with prefilled session code
  const joinUrl = `${new URL('/',serverInfo.joinUrl).href}?code=${encodeURIComponent(sessionCode)}${inviteToken?'#invite='+encodeURIComponent(inviteToken):''}`;

  const copyToClipboard = async () => {
    setCopied(false);setCopyError(false);
    try{await navigator.clipboard.writeText(joinUrl);setCopied(true);setTimeout(()=>setCopied(false),2000);}catch{setCopyError(true);}
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-fade-in">
      <div className="relative w-full max-w-md max-h-[90vh] overflow-y-auto bg-slate-900 border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-2xl animate-scale-in text-center">
        
        {/* Close Button */}
        <button
          onClick={onClose}
          aria-label="Close QR code"
          className="absolute top-4 right-4 p-2 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Title */}
        <div className="flex items-center justify-center gap-2 mb-2">
          <Smartphone className="w-5 h-5 text-blue-400" />
          <h3 className="text-lg font-bold text-white">
            Join on Mobile / Tablet
          </h3>
        </div>

        <p className="text-xs text-slate-400 mb-6">
          {serverInfo.pilot?'Scan the private invitation QR code while admission is open. Wi-Fi or mobile data works; no shared network is needed.':'Open the invitation on the device connected to this local server.'}
        </p>

        {serverInfo.pilot&&role==='trainer'&&<div className="mb-4 space-y-2 border rounded-xl p-3 text-sm text-left"><p role="status">{initialOpen?'Admission open until you start.':open?`Admission open for ${remaining} seconds.`:'Admission closed to new participants.'}</p>{windowAllowed&&<button type="button" className="w-full p-2 rounded-lg bg-blue-600 text-white disabled:opacity-50" disabled={changing||!connected} onClick={updateAdmission}>{changing?'Updating…':open?'Close admission now':'Open admission for 2 minutes'}</button>}{!initialOpen&&!windowAllowed&&sessionStatus==='running'&&<p className="text-xs">Pause the presentation to admit late participants.</p>}<p className="text-xs">The private link and 30-person limit still apply. Existing participants can reconnect at any time before expiry.</p>{admissionError&&<p role="alert" className="text-xs text-rose-700">{admissionError}</p>}</div>}
        {/* QR Code Container */}
        <div className="inline-block max-w-full p-2 sm:p-4 bg-white rounded-2xl shadow-inner mb-6 [&>svg]:max-w-full [&>svg]:h-auto">
          <QRCodeSVG
            value={joinUrl}
            size={280}
            level="H"
            includeMargin={true}
          />
        </div>

        {/* Session Code Highlight */}
        <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 mb-4">
          <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold mb-1">
            Session Code
          </div>
          <div className="font-mono text-2xl font-black text-blue-400 tracking-widest">
            {sessionCode}
          </div>
        </div>

        {/* Link / URL Box */}
        <div className="flex items-center gap-2 bg-slate-950/60 border border-slate-800/80 rounded-xl p-2.5 text-xs text-slate-300">
          <div className="flex-1 min-w-0 break-all select-all font-mono text-left px-1">
            {joinUrl}
          </div>
          <button
            onClick={copyToClipboard}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-medium transition-colors"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>

        {copyError&&<p role="alert" className="mt-2 text-sm">Could not copy automatically. Select and copy the full invitation link above, including the part after #.</p>}
        {/* Network Hint */}
        <div className="mt-4 flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
          <Wifi className="w-3.5 h-3.5 text-emerald-400" />
          <span>{serverInfo.pilot?'Server:':'Local network:'} <strong className="text-slate-300">{serverInfo.ip}</strong></span>
        </div>
      </div>
    </div>
  );
}
