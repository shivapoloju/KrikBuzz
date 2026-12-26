import React, { useRef, useState } from 'react';
import { Sparkles, Mic, MicOff, Send, Volume2, VolumeX, ShieldCheck, ShieldAlert } from 'lucide-react';
import { api } from '../api.js';

const SUGGESTIONS = [
  'Who is the top scorer?',
  'Who has the most wickets?',
  'What is the current run rate?',
  'How many fours and sixes?',
  'What happened in the last over?',
  'What is the weather in Mumbai?',
];

export default function AskMatchPanel({ matchId, token }) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(false);
  const [voiceError, setVoiceError] = useState('');
  const [history, setHistory] = useState([
    {
      role: 'assistant',
      text: 'Ask me anything about this match — I answer strictly from verified ball-by-ball records and refuse questions our data cannot prove.',
      grounded: true,
      source: 'grounded-local',
    },
  ]);

  const recognitionRef = useRef(null);

  const ask = async (qRaw) => {
    const q = (qRaw ?? question).trim();
    if (!q || loading) return;

    setHistory((prev) => [...prev, { role: 'user', text: q }]);
    setQuestion('');
    setLoading(true);
    setVoiceError('');

    try {
      const res = await api.askMatch(matchId, q, token);
      setHistory((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: res.answer,
          grounded: res.grounded,
          refused: res.refused,
          source: res.source,
          asOfSeq: res.asOfSeq,
        },
      ]);

      if (speakReplies && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(res.answer);
        utter.rate = 1.05;
        window.speechSynthesis.speak(utter);
      }
    } catch (err) {
      setHistory((prev) => [
        ...prev,
        { role: 'assistant', text: err.message, grounded: false, error: true },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const toggleVoice = () => {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      setVoiceError('Voice input is not supported in this browser. Try Chrome or Edge.');
      return;
    }

    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }

    setVoiceError('');
    const rec = new SpeechRec();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;

    rec.onstart = () => setListening(true);
    rec.onend = () => setListening(false);
    rec.onerror = () => {
      setListening(false);
      setVoiceError('Could not hear speech clearly. Please try again.');
    };
    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        setQuestion(transcript);
        ask(transcript);
      }
    };

    recognitionRef.current = rec;
    rec.start();
  };

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/70 overflow-hidden flex flex-col">
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-emerald-400" />
          <h3 className="text-sm font-bold text-white">Ask the Match</h3>
          <span className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
            Zero-hallucination
          </span>
        </div>
        <button
          type="button"
          onClick={() => setSpeakReplies((v) => !v)}
          aria-label={speakReplies ? 'Mute spoken answers' : 'Read answers aloud'}
          title={speakReplies ? 'Spoken replies ON' : 'Spoken replies OFF'}
          className={`rounded-lg p-1.5 border text-xs transition-colors ${
            speakReplies
              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
              : 'border-slate-800 text-slate-400 hover:text-slate-200'
          }`}
        >
          {speakReplies ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
        </button>
      </div>

      {/* Suggestion chips */}
      <div className="flex gap-1.5 overflow-x-auto px-3 py-2.5 border-b border-slate-800/70 bg-slate-950/30">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => ask(s)}
            className="shrink-0 rounded-full border border-slate-700/80 bg-slate-900 hover:border-emerald-500/40 hover:text-emerald-200 px-3 py-1 text-[11px] text-slate-300 transition-colors"
          >
            {s}
          </button>
        ))}
      </div>

      {/* Conversation */}
      <div className="max-h-[340px] min-h-[200px] overflow-y-auto p-3.5 space-y-3" aria-live="polite">
        {history.map((item, idx) => (
          <div
            key={idx}
            className={`rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
              item.role === 'user'
                ? 'ml-8 bg-emerald-500/15 border border-emerald-500/30 text-white'
                : 'mr-4 bg-slate-950/70 border border-slate-800 text-slate-200'
            }`}
          >
            <p>{item.text}</p>
            {item.role === 'assistant' && (
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10px]">
                {item.refused ? (
                  <span className="inline-flex items-center gap-1 text-amber-300">
                    <ShieldAlert className="h-3 w-3" /> Refused (not in match data)
                  </span>
                ) : item.grounded ? (
                  <span className="inline-flex items-center gap-1 text-emerald-400">
                    <ShieldCheck className="h-3 w-3" /> Verified from stored balls
                    {item.asOfSeq ? ` (seq #${item.asOfSeq})` : ''}
                  </span>
                ) : null}
                {item.source && <span className="text-slate-500">via {item.source}</span>}
              </div>
            )}
          </div>
        ))}
        {loading && (
          <div className="text-xs text-slate-400 flex items-center gap-2 px-1">
            <Sparkles className="h-3.5 w-3.5 animate-pulse text-emerald-400" />
            Checking stored ball records…
          </div>
        )}
      </div>

      {voiceError && (
        <div className="mx-3 mb-2 rounded-lg bg-amber-500/10 border border-amber-500/25 px-3 py-1.5 text-xs text-amber-300">
          {voiceError}
        </div>
      )}

      {/* Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask();
        }}
        className="p-3 border-t border-slate-800 bg-slate-950/40 flex items-center gap-2"
      >
        <button
          type="button"
          onClick={toggleVoice}
          aria-label={listening ? 'Stop voice input' : 'Ask with voice'}
          title="Voice Ask the Match"
          className={`inline-flex items-center justify-center rounded-xl border p-2.5 transition-colors ${
            listening
              ? 'border-red-500 bg-red-500/20 text-red-300 animate-pulse'
              : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-emerald-400 hover:text-emerald-300'
          }`}
        >
          {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
        </button>

        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder={listening ? 'Listening… speak your question' : 'Ask about runs, wickets, players…'}
          aria-label="Ask a question about the match"
          className="flex-1 min-w-0 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none focus:ring-1 focus:ring-emerald-400"
        />

        <button
          type="submit"
          disabled={loading || !question.trim()}
          aria-label="Submit question"
          className="inline-flex items-center justify-center rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 px-3.5 py-2 text-slate-950 font-semibold transition-colors"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
