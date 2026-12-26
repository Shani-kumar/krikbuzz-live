import React, { useState, useCallback, useRef, useEffect } from 'react';
import { Mic, MicOff, Send, Volume2 } from 'lucide-react';
import { apiRequest } from '../api.js';
import { useVoiceAsk } from '../hooks/useVoiceAsk.js';

const QUICK_QUESTIONS = [
  'Who is the top scorer?',
  'Who took the most wickets?',
  'What is the current run rate?',
];

export function AskMatch({ matchId, embedded = false }) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState([]);
  const [speakReplies, setSpeakReplies] = useState(false);
  const listRef = useRef(null);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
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
      className={
        embedded
          ? 'flex flex-col flex-1 min-h-0'
          : 'rounded-2xl border border-stone-200 bg-white flex flex-col h-[460px] shadow-xs overflow-hidden'
      }
    >
      <div className="px-5 py-3 border-b border-stone-100 bg-stone-50/50 flex items-center justify-between shrink-0">
        <h3 className="text-xs font-bold uppercase tracking-wider text-stone-500">
          {embedded ? 'Grounded Match Q&A' : 'Ask the Match'}
        </h3>
        <button
          type="button"
          onClick={() => setSpeakReplies((v) => !v)}
          aria-pressed={speakReplies}
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition cursor-pointer ${
            speakReplies
              ? 'border-amber-300 bg-amber-50 text-amber-800'
              : 'border-stone-200 bg-white text-stone-600'
          }`}
        >
          <Volume2 className="h-3 w-3" />
          Voice {speakReplies ? 'On' : 'Off'}
        </button>
      </div>

      <div className="px-5 pt-3 pb-2.5 border-b border-stone-100 flex flex-wrap gap-1.5 shrink-0">
        {QUICK_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={loading}
            onClick={() => submitQuestion(q)}
            className="rounded-full border border-stone-200 bg-stone-50 hover:border-stone-900 hover:text-stone-900 px-3 py-1 text-[11px] font-medium text-stone-700 transition cursor-pointer"
          >
            {q}
          </button>
        ))}
      </div>

      <div ref={listRef} className="flex-1 overflow-y-auto custom-scrollbar p-5 space-y-3">
        {history.length === 0 ? (
          <p className="text-xs text-stone-500">
            Ask about live scores, playing XI, top scorers, or bowlers.
          </p>
        ) : (
          history.map((item, idx) => (
            <div key={idx} className="space-y-1.5">
              <div className="text-xs font-bold text-stone-900">You: {item.q}</div>
              <div className="rounded-xl border border-stone-200 bg-stone-50 p-3 text-sm text-stone-800 leading-relaxed">
                {item.a}
              </div>
            </div>
          ))
        )}
        {loading && <p className="text-xs text-stone-500">Checking match data...</p>}
      </div>

      <form onSubmit={handleSubmit} className="p-3.5 border-t border-stone-200 flex gap-2 bg-stone-50/70 shrink-0">
        <label htmlFor="ask-match-input" className="sr-only">
          Ask a question about the match
        </label>
        <input
          id="ask-match-input"
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about scores, wickets, XI..."
          className="flex-1 rounded-full border border-stone-200 bg-white px-4 py-2 text-sm text-stone-900 placeholder:text-stone-400"
        />
        {voiceSupported && (
          <button
            type="button"
            onClick={startListening}
            aria-label={listening ? 'Stop voice input' : 'Start voice input'}
            className={`inline-flex items-center justify-center rounded-full border px-3 py-2 transition cursor-pointer ${
              listening
                ? 'border-rose-500 bg-rose-50 text-rose-600'
                : 'border-stone-200 bg-white text-stone-600 hover:border-stone-900'
            }`}
          >
            {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>
        )}
        <button
          type="submit"
          disabled={loading}
          aria-label="Ask question"
          className="inline-flex items-center justify-center rounded-full bg-stone-900 hover:bg-stone-800 text-white font-semibold px-4 py-2 text-sm transition disabled:opacity-50 cursor-pointer"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </section>
  );
}
