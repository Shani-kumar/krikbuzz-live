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
import { FullScorecard } from './components/FullScorecard.jsx';

const TABS = [
  { id: 'feed', label: 'Commentary' },
  { id: 'scorecard', label: 'Scorecard' },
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
  const [desktopSideTab, setDesktopSideTab] = useState('chat'); // chat | predict | ask
  const [showScorecard, setShowScorecard] = useState(false);
  const [incomingChat, setIncomingChat] = useState([]);
  const [deletedChatIds, setDeletedChatIds] = useState([]);
  const [summaries, setSummaries] = useState([]);
  const [lbRefresh, setLbRefresh] = useState(0);
  const [wicketAlert, setWicketAlert] = useState(null);
  const [notifyEnabled, setNotifyEnabled] = useState(() => {
    return typeof Notification !== 'undefined' && Notification.permission === 'granted';
  });

  const sendBrowserNotification = useCallback(async (title, body) => {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    const opts = { body, icon: '/icon.svg', tag: `krikbuzz-${Date.now()}`, renotify: true };
    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg && reg.active && typeof reg.showNotification === 'function') {
          await reg.showNotification(title, opts);
          return;
        }
      }
    } catch {
      // Fall through to window.Notification
    }
    try {
      new Notification(title, opts);
    } catch {
      // Ignore if OS/browser blocks notifications
    }
  }, []);

  const handleWicket = useCallback(
    (ball) => {
      setWicketAlert(
        `WICKET: ${ball.batsman} (${ball.wicketType || 'out'}) b ${ball.bowler} — ${ball.totalRuns}/${ball.totalWickets}`
      );
      document.title = `WICKET! ${ball.totalRuns}/${ball.totalWickets} · Krikbuzz Live`;
      setTimeout(() => {
        setWicketAlert(null);
        document.title = 'Krikbuzz Live · Match Centre';
      }, 6000);

      if (notifyEnabled) {
        sendBrowserNotification(
          'WICKET! Krikbuzz Live',
          `${ball.batsman} dismissed by ${ball.bowler}. Score: ${ball.totalRuns}/${ball.totalWickets}`
        );
      }
    },
    [notifyEnabled, sendBrowserNotification]
  );

  const handleChat = useCallback((msg) => {
    setIncomingChat((prev) => [...prev.slice(-20), msg]);
  }, []);

  const handleChatDeleted = useCallback((msgId) => {
    setDeletedChatIds((prev) => [...prev.slice(-20), msgId]);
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

  const handleMatchReset = useCallback(() => {
    setSummaries([]);
  }, []);

  const { status: wsStatus, balls, match, setMatch } = useMatchSocket(matchId, {
    onWicket: handleWicket,
    onChat: handleChat,
    onChatDeleted: handleChatDeleted,
    onPredictionScored: handlePredictionScored,
    onInningsSummary: handleInningsSummary,
    onMatchReset: handleMatchReset,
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
    if (typeof Notification === 'undefined') {
      setWicketAlert('Browser notifications are not supported on this device.');
      setTimeout(() => setWicketAlert(null), 4000);
      return;
    }
    if (Notification.permission === 'denied') {
      setWicketAlert('Notifications are blocked in your browser settings.');
      setTimeout(() => setWicketAlert(null), 4000);
      return;
    }
    if (Notification.permission === 'granted') {
      const next = !notifyEnabled;
      setNotifyEnabled(next);
      setWicketAlert(next ? 'Wicket push alerts enabled.' : 'Wicket push alerts paused.');
      setTimeout(() => setWicketAlert(null), 3000);
      if (next) {
        sendBrowserNotification('Krikbuzz Live', 'Wicket alerts are active!');
      }
      return;
    }
    const perm = await Notification.requestPermission();
    const granted = perm === 'granted';
    setNotifyEnabled(granted);
    if (granted) {
      setWicketAlert('Wicket push alerts enabled.');
      setTimeout(() => setWicketAlert(null), 3000);
      sendBrowserNotification('Krikbuzz Live', 'Wicket alerts are now enabled!');
    } else {
      setWicketAlert('Notification permission was not granted.');
      setTimeout(() => setWicketAlert(null), 3000);
    }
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
    <div className="min-h-screen text-slate-900 flex flex-col">
      <header className="sticky top-0 z-30 border-b border-stone-200 bg-[#faf9f6]">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2.5">
              <span className="h-7 w-7 rounded-lg bg-stone-900 text-amber-400 font-black text-sm flex items-center justify-center">
                K
              </span>
              <h1 className="text-lg font-extrabold tracking-tight text-stone-900">
                krikbuzz<span className="text-stone-500 font-semibold">.live</span>
              </h1>
            </div>
            <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-stone-200/70 px-2.5 py-0.5 text-[11px] font-semibold text-stone-700">
              <span className="h-1.5 w-1.5 rounded-full bg-rose-600 animate-pulse" />
              Match Centre
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            {user?.role === 'admin' && (
              <button
                type="button"
                onClick={handleAdminStep}
                className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 border border-amber-200 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 transition cursor-pointer"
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
              className={`rounded-full border p-2 text-xs transition cursor-pointer ${
                notifyEnabled
                  ? 'border-sky-300 bg-sky-50 text-sky-700'
                  : 'border-slate-200/90 bg-white/90 text-slate-500 hover:text-slate-900 hover:border-slate-300'
              }`}
            >
              {notifyEnabled ? <Bell className="h-4 w-4" /> : <BellOff className="h-4 w-4" />}
            </button>

            {user ? (
              <div className="flex items-center gap-2">
                <span className="hidden sm:inline-flex items-center rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
                  {user.name}
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Sign Out</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAuthOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-full bg-slate-900 hover:bg-slate-800 px-4 py-1.5 text-xs font-semibold text-white shadow-xs transition cursor-pointer"
              >
                <LogIn className="h-3.5 w-3.5" />
                Sign In
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {wicketAlert && (
          <div
            role="alert"
            className="fixed top-16 left-4 right-4 sm:top-auto sm:left-auto sm:bottom-5 sm:right-5 sm:max-w-sm z-40 rounded-xl border border-rose-400/50 bg-rose-600 px-4 py-2.5 text-xs sm:text-sm font-bold text-white shadow-lg flex items-center justify-between gap-3"
          >
            <span className="truncate">{wicketAlert}</span>
            <button
              type="button"
              onClick={() => setWicketAlert(null)}
              aria-label="Dismiss wicket alert"
              className="text-white/80 hover:text-white shrink-0 text-base leading-none cursor-pointer"
            >
              ×
            </button>
          </div>
        )}

        <Scoreboard
          match={match}
          balls={balls}
          wsStatus={wsStatus}
          summaries={summaries}
          showScorecard={showScorecard}
          onToggleScorecard={() => setShowScorecard((v) => !v)}
        />

        {showScorecard && (
          <div className="hidden lg:block">
            <FullScorecard match={match} lastSeq={match?.lastSeq} />
          </div>
        )}

        {/* Mobile Tab Navigation (clean scrollable underline tabs) */}
        <nav
          aria-label="Match sections"
          className="flex items-center gap-6 overflow-x-auto no-scrollbar border-b border-stone-200 px-1 lg:hidden"
        >
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              aria-current={activeTab === t.id ? 'page' : undefined}
              className={`shrink-0 pb-2.5 text-xs font-bold border-b-2 transition cursor-pointer ${
                activeTab === t.id
                  ? 'border-stone-900 text-stone-900'
                  : 'border-transparent text-stone-500 hover:text-stone-800'
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>

        {/* Main Content Grid: Symmetrical 2-Column Match Centre */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <div className={`lg:col-span-7 ${activeTab === 'feed' ? 'block' : 'hidden lg:block'}`}>
            <BallFeed balls={balls} />
          </div>

          <div className={`lg:col-span-12 ${activeTab === 'scorecard' ? 'block lg:hidden' : 'hidden'}`}>
            <FullScorecard match={match} lastSeq={match?.lastSeq} />
          </div>

          {/* Desktop Tabbed Interactive Hub (Chat / Predict / Ask) */}
          <div className="hidden lg:flex lg:col-span-5 flex-col rounded-2xl border border-stone-200 bg-white h-[520px] shadow-xs overflow-hidden">
            <div
              role="tablist"
              aria-label="Interactive match tools"
              className="grid grid-cols-3 gap-1 p-1.5 border-b border-stone-200 bg-stone-50/90 shrink-0"
            >
              {[
                { id: 'chat', label: 'Fan Chat' },
                { id: 'predict', label: 'Predict' },
                { id: 'ask', label: 'Ask Match' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={desktopSideTab === t.id}
                  onClick={() => setDesktopSideTab(t.id)}
                  className={`rounded-xl py-2 text-xs font-bold transition cursor-pointer ${
                    desktopSideTab === t.id
                      ? 'bg-stone-900 text-white shadow-xs'
                      : 'text-stone-600 hover:text-stone-900 hover:bg-stone-200/50'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex-1 min-h-0 flex flex-col">
              {desktopSideTab === 'chat' && (
                <FanChat
                  matchId={matchId}
                  user={user}
                  incomingMessages={incomingChat}
                  deletedMessageIds={deletedChatIds}
                  onRequireAuth={() => setAuthOpen(true)}
                  embedded
                />
              )}
              {desktopSideTab === 'predict' && (
                <PredictionsPanel
                  match={match}
                  user={user}
                  onRequireAuth={() => setAuthOpen(true)}
                  refreshSignal={lbRefresh}
                  embedded
                />
              )}
              {desktopSideTab === 'ask' && <AskMatch matchId={matchId} embedded />}
            </div>
          </div>

          {/* Mobile Single-Tab Views */}
          <div className={`lg:hidden ${activeTab === 'chat' ? 'block' : 'hidden'}`}>
            <FanChat
              matchId={matchId}
              user={user}
              incomingMessages={incomingChat}
              deletedMessageIds={deletedChatIds}
              onRequireAuth={() => setAuthOpen(true)}
            />
          </div>

          <div className={`lg:hidden ${activeTab === 'predict' ? 'block' : 'hidden'}`}>
            <PredictionsPanel
              match={match}
              user={user}
              onRequireAuth={() => setAuthOpen(true)}
              refreshSignal={lbRefresh}
            />
          </div>

          <div className={`lg:hidden ${activeTab === 'ask' ? 'block' : 'hidden'}`}>
            <AskMatch matchId={matchId} />
          </div>
        </div>
      </main>

      <footer className="mt-8 border-t border-stone-200/80 bg-[#faf9f6]/80">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-4 flex flex-col sm:flex-row items-center justify-between gap-1.5 text-center sm:text-left text-xs text-stone-500">
          <span className="font-bold text-stone-700">krikbuzz.live</span>
          <span>Live Cricket Match Centre</span>
        </div>
      </footer>

      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onAuthSuccess={(u) => setUser(u)}
      />
    </div>
  );
}
