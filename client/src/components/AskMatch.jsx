import React, { useState, useCallback, useRef, useEffect } from 'react';
import { Mic, MicOff, Send, Volume2 } from 'lucide-react';
import { apiRequest } from '../api.js';
import { useVoiceAsk } from '../hooks/useVoiceAsk.js';

const QUICK_QUESTIONS = [
  'Who is the top scorer?',
  'Who took the most wickets?',
  'What is the current run rate?',
];

export function AskMatch({ matchId }) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState([]);
  const [speakReplies, setSpeakReplies] = useState(false);
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [history.length, loading]);

  const submitQuestion = useCallback(
    async (qText) => {
      const cleaned = (qText || '').trim();
      if (!cleaned) return;
      setLoading(true);
      setQuestion('');
      try {
        const data = await apiRequest(`/api/matches/${matchId}/ask`, {
          method: 'POST',
          body: JSON.stringify({ question: cleaned }),
        });
        setHistory((prev) => [...prev, { q: cleaned, a: data.answer }]);
        return data.answer;
      } catch (err) {
        setHistory((prev) => [...prev, { q: cleaned, a: `Error: ${err.message}` }]);
      } finally {
        setLoading(false);
      }
      return null;
    },
    [matchId]
  );

  const { supported: voiceSupported, listening, startListening, speak } = useVoiceAsk(
    async (transcript) => {
      const ans = await submitQuestion(transcript);
      if (ans && speakReplies) speak(ans);
    }
  );

  const handleSubmit = async (e) => {
    e.preventDefault();
    const ans = await submitQuestion(question);
    if (ans && speakReplies) speak(ans);
  };

  return (
    <section
      aria-label="Ask the Match"
      className="rounded-lg border border-slate-200 bg-white flex flex-col h-[400px] shadow-xs"
    >
      <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between shrink-0">
        <h3 className="text-sm font-bold text-slate-900">Ask the Match</h3>
        <button
          type="button"
          onClick={() => setSpeakReplies((v) => !v)}
          aria-pressed={speakReplies}
          className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium transition cursor-pointer ${
            speakReplies
              ? 'border-[#007a5a] bg-emerald-50 text-[#007a5a]'
              : 'border-slate-200 bg-slate-50 text-slate-600'
          }`}
        >
          <Volume2 className="h-3 w-3" />
          Voice {speakReplies ? 'On' : 'Off'}
        </button>
      </div>

      <div className="px-4 pt-2.5 pb-2 border-b border-slate-100 flex flex-wrap gap-1.5 shrink-0">
        {QUICK_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={loading}
            onClick={() => submitQuestion(q)}
            className="rounded border border-slate-200 bg-slate-50 hover:border-[#007a5a] px-2 py-1 text-[11px] text-slate-700 transition cursor-pointer"
          >
            {q}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-2.5">
        {history.length === 0 ? (
          <p className="text-xs text-slate-500">
            Ask about scores, playing XI, top scorers, or bowlers.
          </p>
        ) : (
          history.map((item, idx) => (
            <div key={idx} className="space-y-1">
              <div className="text-xs font-bold text-[#007a5a]">You: {item.q}</div>
              <div className="rounded border border-slate-200 bg-slate-50 p-2.5 text-sm text-slate-800">
                {item.a}
              </div>
            </div>
          ))
        )}
        {loading && <p className="text-xs text-slate-500">Checking match data...</p>}
        <div ref={bottomRef} />
      </div>

      <form onSubmit={handleSubmit} className="p-3 border-t border-slate-200 flex gap-2 shrink-0">
        <label htmlFor="ask-match-input" className="sr-only">
          Ask a question about the match
        </label>
        <input
          id="ask-match-input"
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about scores, wickets, XI..."
          className="flex-1 rounded border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400"
        />
        {voiceSupported && (
          <button
            type="button"
            onClick={startListening}
            aria-label={listening ? 'Stop voice input' : 'Start voice input'}
            className={`inline-flex items-center justify-center rounded border px-2.5 py-1.5 transition cursor-pointer ${
              listening
                ? 'border-rose-500 bg-rose-50 text-rose-600'
                : 'border-slate-300 bg-slate-50 text-slate-600 hover:border-[#007a5a]'
            }`}
          >
            {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>
        )}
        <button
          type="submit"
          disabled={loading}
          aria-label="Ask question"
          className="inline-flex items-center justify-center rounded bg-[#007a5a] hover:bg-[#00664b] text-white font-semibold px-3 py-1.5 text-sm transition disabled:opacity-50 cursor-pointer"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </section>
  );
}
