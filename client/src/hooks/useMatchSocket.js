import { useEffect, useRef, useState, useCallback } from 'react';

const OFFLINE_CACHE_KEY = 'krikbuzz_offline_snapshot';

export function useMatchSocket(matchId, { onWicket, onChat, onChatDeleted, onPredictionScored, onInningsSummary, onMatchReset } = {}) {
  const [status, setStatus] = useState('connecting'); // connecting | live | offline | reconnecting
  const [balls, setBalls] = useState(() => {
    try {
      const cached = JSON.parse(localStorage.getItem(`${OFFLINE_CACHE_KEY}_balls_${matchId}`) || '[]');
      return Array.isArray(cached) ? cached : [];
    } catch {
      return [];
    }
  });
  const [match, setMatch] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(`${OFFLINE_CACHE_KEY}_match_${matchId}`) || 'null');
    } catch {
      return null;
    }
  });

  const lastSeqRef = useRef(0);
  const wsRef = useRef(null);
  const retryTimerRef = useRef(null);
  const attemptRef = useRef(0);
  const callbacksRef = useRef({ onWicket, onChat, onChatDeleted, onPredictionScored, onInningsSummary, onMatchReset });
  callbacksRef.current = { onWicket, onChat, onChatDeleted, onPredictionScored, onInningsSummary, onMatchReset };

  const connect = useCallback(() => {
    if (!matchId) return;
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) return;

    const apiBase = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
    let wsBase;
    if (import.meta.env.VITE_WS_URL) {
      wsBase = import.meta.env.VITE_WS_URL.replace(/\/$/, '');
    } else if (apiBase) {
      wsBase = apiBase.replace(/^https:/, 'wss:').replace(/^http:/, 'ws:');
    } else {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      wsBase = `${protocol}//${window.location.host}`;
    }

    const wsUrl = `${wsBase}/ws?matchId=${encodeURIComponent(matchId)}&since=${lastSeqRef.current}`;
    setStatus(attemptRef.current > 0 ? 'reconnecting' : 'connecting');

    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      attemptRef.current = 0;
      setStatus('live');
    };

    ws.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data);

        if (payload.type === 'ball') {
          if (payload.seq <= lastSeqRef.current) return;
          lastSeqRef.current = payload.seq;
          setBalls((prev) => {
            if (prev.some((b) => b.seq === payload.seq)) return prev;
            const next = [...prev, payload].slice(-120);
            try {
              localStorage.setItem(`${OFFLINE_CACHE_KEY}_balls_${matchId}`, JSON.stringify(next));
            } catch {}
            return next;
          });
          if (payload.isWicket) {
            callbacksRef.current.onWicket?.(payload);
          }
        } else if (payload.type === 'commentary_update') {
          setBalls((prev) =>
            prev.map((b) => (b.seq === payload.seq ? { ...b, commentary: payload.commentary } : b))
          );
        } else if (payload.type === 'match_update') {
          setMatch(payload.match);
          try {
            localStorage.setItem(`${OFFLINE_CACHE_KEY}_match_${matchId}`, JSON.stringify(payload.match));
          } catch {}
        } else if (payload.type === 'match_reset') {
          lastSeqRef.current = 0;
          setBalls([]);
          setMatch(payload.match);
          try {
            localStorage.removeItem(`${OFFLINE_CACHE_KEY}_balls_${matchId}`);
            localStorage.setItem(`${OFFLINE_CACHE_KEY}_match_${matchId}`, JSON.stringify(payload.match));
          } catch {}
          callbacksRef.current.onMatchReset?.();
        } else if (payload.type === 'chat') {
          callbacksRef.current.onChat?.(payload.message);
        } else if (payload.type === 'chat_deleted') {
          callbacksRef.current.onChatDeleted?.(payload.messageId);
        } else if (payload.type === 'prediction_scored') {
          callbacksRef.current.onPredictionScored?.(payload);
        } else if (payload.type === 'innings_summary') {
          callbacksRef.current.onInningsSummary?.(payload);
        }
      } catch {
        // Ignore malformed WS message
      }
    };

    ws.onclose = () => {
      setStatus(navigator.onLine ? 'reconnecting' : 'offline');
      const delay = Math.min(8000, 600 * Math.pow(1.6, attemptRef.current));
      attemptRef.current += 1;
      retryTimerRef.current = setTimeout(connect, delay);
    };

    ws.onerror = () => {
      ws.close();
    };
  }, [matchId]);

  useEffect(() => {
    lastSeqRef.current = 0;
    connect();

    const handleOnline = () => connect();
    const handleOffline = () => setStatus('offline');
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      clearTimeout(retryTimerRef.current);
      wsRef.current?.close();
    };
  }, [connect]);

  return { status, balls, match, setMatch };
}
