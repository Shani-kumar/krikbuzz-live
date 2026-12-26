import React, { useState, useEffect, useRef } from 'react';
import { Send, AlertCircle, MessageSquare, Trash2 } from 'lucide-react';
import { apiRequest } from '../api.js';

function getInitials(name) {
  return (name || 'F')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');
}

export function FanChat({ matchId, user, incomingMessages, deletedMessageIds = [], onRequireAuth, embedded = false }) {
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const listRef = useRef(null);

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
    if (!deletedMessageIds.length) return;
    const lastDeleted = deletedMessageIds[deletedMessageIds.length - 1];
    setMessages((prev) => prev.filter((m) => m.id !== lastDeleted));
  }, [deletedMessageIds]);

  useEffect(() => {
    if (messages.length > 0 && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages.length]);

  const handleDelete = async (msgId) => {
    try {
      await apiRequest(`/api/matches/${matchId}/chat/${msgId}`, { method: 'DELETE' });
      setMessages((prev) => prev.filter((m) => m.id !== msgId));
    } catch (err) {
      setError(err.message);
    }
  };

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
      className={
        embedded
          ? 'flex flex-col flex-1 min-h-0'
          : 'rounded-2xl border border-stone-200 bg-white flex flex-col h-[460px] shadow-xs overflow-hidden'
      }
    >
      {!embedded && (
        <div className="px-5 py-3.5 border-b border-stone-200 bg-stone-50/80 flex items-center justify-between shrink-0">
          <h3 className="text-sm font-bold text-stone-900 flex items-center gap-2">
            <MessageSquare className="h-4 w-4 text-amber-600" />
            Fan Chat
          </h3>
          <span className="rounded-full bg-white border border-stone-200 px-2.5 py-0.5 text-[11px] font-medium text-stone-500">
            5 msg / 10s
          </span>
        </div>
      )}

      {messages.length === 0 ? (
        <div className="flex-1 flex items-center justify-center px-5 py-6 text-xs text-stone-500 text-center">
          No messages yet. Say hi to kick off the match chat!
        </div>
      ) : (
        <div ref={listRef} className="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-3">
          {messages.map((m) => (
            <div key={m.id} className="flex items-start gap-2.5">
              <div className="h-7 w-7 rounded-full bg-stone-200 text-stone-800 font-bold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                {getInitials(m.user_name)}
              </div>
              <div className="rounded-2xl rounded-tl-sm bg-stone-100 px-3.5 py-2 text-sm min-w-0 max-w-[85%] flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-bold text-stone-700 mb-0.5">{m.user_name}</div>
                  <div className="text-stone-800 break-words leading-snug">{m.text}</div>
                </div>
                {user?.role === 'admin' && (
                  <button
                    type="button"
                    onClick={() => handleDelete(m.id)}
                    aria-label="Delete message"
                    title="Delete message (Admin)"
                    className="text-stone-400 hover:text-rose-600 p-0.5 shrink-0 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mx-4 mb-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 flex items-center gap-1.5 shrink-0"
        >
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSend} className="p-3.5 border-t border-stone-200 flex gap-2 bg-stone-50/70 shrink-0">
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
          className="flex-1 rounded-full border border-stone-200 bg-white px-4 py-2 text-sm text-stone-900 placeholder:text-stone-400"
        />
        <button
          type="submit"
          disabled={sending}
          aria-label="Send message"
          className="inline-flex items-center justify-center rounded-full bg-stone-900 hover:bg-stone-800 text-white font-semibold px-4 py-2 text-sm transition disabled:opacity-50 cursor-pointer"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </section>
  );
}
