import React, { useState, useEffect, useCallback } from 'react';
import { Bell, BellOff, LogIn, LogOut, Shield } from 'lucide-react';
import { apiRequest } from './api.js';
import { useMatchSocket } from './hooks/useMatchSocket.js';
import { Scoreboard } from './components/Scoreboard.jsx';
import { BallFeed } from './components/BallFeed.jsx';
import { PredictionsPanel } from './components/PredictionsPanel.jsx';
import { FanChat } from './components/FanChat.jsx';
import { AskMatch } from './components/AskMatch.jsx';
import { AuthModal } from './components/AuthModal.jsx';

const TABS = [
  { id: 'feed', label: 'Commentary' },
  { id: 'predict', label: 'Predict' },
  { id: 'chat', label: 'Fan Chat' },
  { id: 'ask', label: 'Ask Match' },
];

export default function App() {
  const [matchId] = useState('demo');
  const [user, setUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('krikbuzz_user') || 'null');
    } catch {
      return null;
    }
  });
  const [authOpen, setAuthOpen] = useState(false);
  const [activeTab, setActiveTab] = useState('feed');
  const [incomingChat, setIncomingChat] = useState([]);
  const [summaries, setSummaries] = useState([]);
  const [lbRefresh, setLbRefresh] = useState(0);
  const [wicketAlert, setWicketAlert] = useState(null);
  const [notifyEnabled, setNotifyEnabled] = useState(() => {
    return typeof Notification !== 'undefined' && Notification.permission === 'granted';
  });

  const handleWicket = useCallback(
    (ball) => {
      setWicketAlert(
        `WICKET: ${ball.batsman} (${ball.wicketType || 'out'}) b ${ball.bowler} — ${ball.totalRuns}/${ball.totalWickets}`
      );
      setTimeout(() => setWicketAlert(null), 6000);

      if (notifyEnabled && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try {
          new Notification('WICKET - Krikbuzz Live', {
            body: `${ball.batsman} dismissed by ${ball.bowler}. Score: ${ball.totalRuns}/${ball.totalWickets}`,
            icon: '/icon.svg',
          });
        } catch {
          // Ignore notification errors in restricted contexts
        }
      }
    },
    [notifyEnabled]
  );

  const handleChat = useCallback((msg) => {
    setIncomingChat((prev) => [...prev.slice(-20), msg]);
  }, []);

  const handlePredictionScored = useCallback(() => {
    setLbRefresh((n) => n + 1);
  }, []);

  const handleInningsSummary = useCallback((summary) => {
    setSummaries((prev) => {
      if (prev.some((s) => s.innings === summary.innings)) return prev;
      return [...prev, summary];
    });
  }, []);

  const { status: wsStatus, balls, match, setMatch } = useMatchSocket(matchId, {
    onWicket: handleWicket,
    onChat: handleChat,
    onPredictionScored: handlePredictionScored,
    onInningsSummary: handleInningsSummary,
  });

  useEffect(() => {
    apiRequest(`/api/matches/${matchId}`)
      .then((data) => {
        if (data.match) setMatch(data.match);
        if (data.summaries) setSummaries(data.summaries);
      })
      .catch(() => {});
  }, [matchId, setMatch]);

  useEffect(() => {
    const onAuthExpired = () => {
      setUser(null);
      setAuthOpen(true);
    };
    window.addEventListener('krikbuzz:auth_expired', onAuthExpired);
    return () => window.removeEventListener('krikbuzz:auth_expired', onAuthExpired);
  }, []);

  const toggleNotifications = async () => {
    if (typeof Notification === 'undefined') return;
    if (Notification.permission === 'granted') {
      setNotifyEnabled((v) => !v);
      return;
    }
    const perm = await Notification.requestPermission();
    setNotifyEnabled(perm === 'granted');
  };

  const handleLogout = () => {
    localStorage.removeItem('krikbuzz_token');
    localStorage.removeItem('krikbuzz_user');
    setUser(null);
  };

  const handleAdminStep = async () => {
    try {
      await apiRequest(`/api/matches/${matchId}/simulate`, {
        method: 'POST',
        body: JSON.stringify({ action: 'step' }),
      });
    } catch {
      // Ignore
    }
  };

  return (
    <div className="min-h-screen bg-[#f2f4f7] text-slate-900 flex flex-col">
      <header className="sticky top-0 z-30 bg-[#007a5a] text-white shadow-sm">
        <div className="mx-auto max-w-6xl px-4 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h1 className="text-lg sm:text-xl font-extrabold tracking-tight text-white">
              krikbuzz
            </h1>
            <span className="hidden sm:inline-block rounded bg-white/15 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-white">
              Live Match Centre
            </span>
          </div>

          <div className="flex items-center gap-2">
            {user?.role === 'admin' && (
              <button
                type="button"
                onClick={handleAdminStep}
                className="inline-flex items-center gap-1 rounded bg-amber-400 px-2.5 py-1 text-xs font-bold text-slate-900 hover:bg-amber-300 cursor-pointer"
              >
                <Shield className="h-3.5 w-3.5" />
                Bowl Ball
              </button>
            )}

            <button
              type="button"
              onClick={toggleNotifications}
              aria-label={notifyEnabled ? 'Disable wicket alerts' : 'Enable wicket alerts'}
              title={notifyEnabled ? 'Wicket alerts ON' : 'Enable wicket alerts'}
              className={`rounded p-1.5 text-xs transition cursor-pointer ${
                notifyEnabled ? 'bg-white text-[#007a5a]' : 'bg-white/15 text-white hover:bg-white/25'
              }`}
            >
              {notifyEnabled ? <Bell className="h-4 w-4" /> : <BellOff className="h-4 w-4" />}
            </button>

            {user ? (
              <div className="flex items-center gap-2">
                <span className="hidden sm:inline text-xs font-medium text-white/90">
                  {user.name}
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1 rounded bg-white/15 hover:bg-white/25 px-2.5 py-1 text-xs font-semibold text-white cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Sign Out</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAuthOpen(true)}
                className="inline-flex items-center gap-1 rounded bg-white px-3 py-1 text-xs font-bold text-[#007a5a] hover:bg-slate-100 transition cursor-pointer"
              >
                <LogIn className="h-3.5 w-3.5" />
                Sign In
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-3 sm:px-4 py-4 space-y-4">
        {wicketAlert && (
          <div
            role="alert"
            className="rounded-lg border border-rose-300 bg-rose-50 px-4 py-2.5 text-sm font-bold text-rose-800"
          >
            {wicketAlert}
          </div>
        )}

        <Scoreboard match={match} balls={balls} wsStatus={wsStatus} summaries={summaries} />

        {/* Mobile Tab Navigation */}
        <nav aria-label="Match sections" className="grid grid-cols-4 border-b border-slate-200 bg-white rounded-lg overflow-hidden lg:hidden">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              aria-current={activeTab === t.id ? 'page' : undefined}
              className={`py-2.5 text-xs font-bold transition cursor-pointer border-b-2 ${
                activeTab === t.id
                  ? 'border-[#007a5a] text-[#007a5a] bg-emerald-50/50'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>

        {/* Main Content Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className={`lg:col-span-7 ${activeTab === 'feed' ? 'block' : 'hidden lg:block'}`}>
            <BallFeed balls={balls} />
          </div>

          <div className={`lg:col-span-5 ${activeTab === 'chat' ? 'block' : 'hidden lg:block'}`}>
            <FanChat
              matchId={matchId}
              user={user}
              incomingMessages={incomingChat}
              onRequireAuth={() => setAuthOpen(true)}
            />
          </div>

          <div className={`lg:col-span-6 ${activeTab === 'predict' ? 'block' : 'hidden lg:block'}`}>
            <PredictionsPanel
              match={match}
              user={user}
              onRequireAuth={() => setAuthOpen(true)}
              refreshSignal={lbRefresh}
            />
          </div>

          <div className={`lg:col-span-6 ${activeTab === 'ask' ? 'block' : 'hidden lg:block'}`}>
            <AskMatch matchId={matchId} />
          </div>
        </div>
      </main>

      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onAuthSuccess={(u) => setUser(u)}
      />
    </div>
  );
}
