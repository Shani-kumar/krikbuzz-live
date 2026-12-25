import React, { useState, useEffect, useRef } from 'react';
import { Send, AlertCircle } from 'lucide-react';
import { apiRequest } from '../api.js';

export function FanChat({ matchId, user, incomingMessages, onRequireAuth }) {
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const bottomRef = useRef(null);

  useEffect(() => {
    apiRequest(`/api/matches/${matchId}/chat`)
      .then((data) => setMessages(data.messages || []))
      .catch(() => {});
  }, [matchId]);

  useEffect(() => {
    if (!incomingMessages.length) return;
    const latest = incomingMessages[incomingMessages.length - 1];
    setMessages((prev) => {
      if (prev.some((m) => m.id === latest.id)) return prev;
      return [...prev, latest].slice(-80);
    });
  }, [incomingMessages]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleSend = async (e) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    const trimmed = text.trim();
    if (!trimmed) return;

    setSending(true);
    setError('');
    try {
      const data = await apiRequest(`/api/matches/${matchId}/chat`, {
        method: 'POST',
        body: JSON.stringify({ text: trimmed }),
      });
      setMessages((prev) => (prev.some((m) => m.id === data.message.id) ? prev : [...prev, data.message]));
      setText('');
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  };

  return (
    <section
      aria-label="Fan Chat"
      className="rounded-lg border border-slate-200 bg-white flex flex-col h-[440px] shadow-xs"
    >
      <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
        <h3 className="text-sm font-bold text-slate-900">Fan Chat</h3>
        <span className="text-[11px] text-slate-500">5 msg / 10s</span>
      </div>

      <div className="flex-1 overflow-y-auto custom-scrollbar p-3 space-y-2">
        {messages.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-slate-500 text-center">
            No messages yet. Join the match conversation.
          </div>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              className="rounded border border-slate-100 bg-slate-50 px-2.5 py-1.5 text-sm"
            >
              <span className="font-bold text-[#007a5a] mr-1.5">{m.user_name}:</span>
              <span className="text-slate-800 break-words">{m.text}</span>
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </div>

      {error && (
        <div
          role="alert"
          className="mx-3 mb-2 rounded border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs text-rose-700 flex items-center gap-1.5"
        >
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSend} className="p-3 border-t border-slate-200 flex gap-2">
        <label htmlFor="fan-chat-input" className="sr-only">
          Send a chat message
        </label>
        <input
          id="fan-chat-input"
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={user ? 'Write a message...' : 'Sign in to chat...'}
          maxLength={500}
          className="flex-1 rounded border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400"
        />
        <button
          type="submit"
          disabled={sending}
          aria-label="Send message"
          className="inline-flex items-center justify-center rounded bg-[#007a5a] hover:bg-[#00664b] text-white font-semibold px-3 py-1.5 text-sm transition disabled:opacity-50 cursor-pointer"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </section>
  );
}
