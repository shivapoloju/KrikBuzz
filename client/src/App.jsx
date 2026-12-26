import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  Bell,
  BellOff,
  ClipboardList,
  LogOut,
  MessageSquare,
  Radio,
  Sparkles,
  Target,
  User,
  Volume2,
  VolumeX,
  WifiOff,
  RefreshCw,
} from 'lucide-react';
import { api, cacheMatchData, getCachedMatchData, getStoredAuth, setStoredAuth } from './api.js';
import { useMatchSocket } from './useMatchSocket.js';
import { playBallSound, unlockAudio } from './sound.js';
import Scoreboard from './components/Scoreboard.jsx';
import BallFeed from './components/BallFeed.jsx';
import ScorecardTable from './components/ScorecardTable.jsx';
import AnalyticsPanel from './components/AnalyticsPanel.jsx';
import PredictionsPanel from './components/PredictionsPanel.jsx';
import ReactionsBar from './components/ReactionsBar.jsx';
import ChatPanel from './components/ChatPanel.jsx';
import AskMatchPanel from './components/AskMatchPanel.jsx';
import AuthModal from './components/AuthModal.jsx';
import AdminPanel from './components/AdminPanel.jsx';

const MOBILE_TABS = [
  { id: 'feed', label: 'Feed', icon: Radio },
  { id: 'scorecard', label: 'Score', icon: ClipboardList },
  { id: 'charts', label: 'Charts', icon: BarChart3 },
  { id: 'predict', label: 'Predict', icon: Target },
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'ask', label: 'Ask AI', icon: Sparkles },
];

const DESKTOP_TABS = [
  { id: 'feed', label: 'Live Feed', icon: Radio },
  { id: 'scorecard', label: 'Scorecard', icon: ClipboardList },
  { id: 'charts', label: 'Charts', icon: BarChart3 },
  { id: 'predict', label: 'Predict & Board', icon: Target },
  { id: 'ask', label: 'Ask the Match', icon: Sparkles },
];

export default function App() {
  const [matches, setMatches] = useState([]);
  const [matchId, setMatchId] = useState('demo');
  const [activeMatch, setActiveMatch] = useState(null);
  const [scorecard, setScorecard] = useState(null);
  const [balls, setBalls] = useState([]);
  const [inningsSummaries, setInningsSummaries] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [myPredictions, setMyPredictions] = useState([]);
  const [chatMessages, setChatMessages] = useState([]);
  const [viewers, setViewers] = useState(1);

  const [auth, setAuth] = useState(() => getStoredAuth());
  const [authOpen, setAuthOpen] = useState(false);
  const [activeTab, setActiveTab] = useState('feed');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [usingCache, setUsingCache] = useState(false);
  const [cacheSavedAt, setCacheSavedAt] = useState(null);

  const [wicketAlerts, setWicketAlerts] = useState(false);
  const [soundFx, setSoundFx] = useState(false);
  const [poll, setPoll] = useState(null);
  const [floatingReactions, setFloatingReactions] = useState([]);
  const [toast, setToast] = useState(null);

  const showToast = useCallback((text, tone = 'info') => {
    setToast({ text, tone, id: Date.now() });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  // Verify stored token on boot
  useEffect(() => {
    if (!auth.token) return;
    api.me(auth.token).catch(() => {
      setStoredAuth(null, null);
      setAuth({ token: null, user: null });
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const loadMatchData = useCallback(async (id, currentToken) => {
    setLoading(true);
    setError('');
    try {
      const [listRes, detailRes, chatRes, pollRes] = await Promise.all([
        api.listMatches(),
        api.getMatch(id),
        api.getChat(id, 60),
        api.getPoll(id, currentToken).catch(() => ({ poll: null })),
      ]);
      setMatches(listRes.matches || []);
      setActiveMatch(detailRes.match);
      setScorecard(detailRes.scorecard);
      setInningsSummaries(detailRes.inningsSummaries || []);
      setLeaderboard(detailRes.leaderboard || []);
      setChatMessages(chatRes.messages || []);
      if (pollRes?.poll) setPoll(pollRes.poll);
      setUsingCache(false);
      setCacheSavedAt(null);

      cacheMatchData(id, {
        match: detailRes.match,
        scorecard: detailRes.scorecard,
        inningsSummaries: detailRes.inningsSummaries || [],
        leaderboard: detailRes.leaderboard || [],
      });

      if (currentToken) {
        api
          .myPredictions(id, currentToken)
          .then((r) => setMyPredictions(r.predictions || []))
          .catch(() => {});
      } else {
        setMyPredictions([]);
      }
    } catch (err) {
      const cached = getCachedMatchData(id);
      if (cached) {
        setActiveMatch(cached.match);
        setScorecard(cached.scorecard);
        setInningsSummaries(cached.inningsSummaries || []);
        setLeaderboard(cached.leaderboard || []);
        setUsingCache(true);
        setCacheSavedAt(cached.savedAt);
        setError('');
      } else {
        setError(err.message || 'Unable to load live match data.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setBalls([]);
    loadMatchData(matchId, auth.token);
  }, [matchId, auth.token, loadMatchData]);

  // Persist scorecard updates for offline PWA resilience
  useEffect(() => {
    if (scorecard && activeMatch && !usingCache) {
      cacheMatchData(matchId, {
        match: activeMatch,
        scorecard,
        inningsSummaries,
        leaderboard,
      });
    }
  }, [scorecard, activeMatch, inningsSummaries, leaderboard, matchId, usingCache]);

  const notifyWicket = useCallback(
    (ball, nextSc) => {
      const msg = `WICKET! ${ball.dismissedPlayer || ball.striker} out (${ball.wicketKind || 'out'}) · ${nextSc?.battingTeam || ball.battingTeam} ${nextSc?.runs ?? ''}/${nextSc?.wickets ?? ''}`;
      showToast(msg, 'wicket');
      if (wicketAlerts && 'Notification' in window && Notification.permission === 'granted') {
        try {
          new Notification('Krikbuzz Live · Wicket!', {
            body: msg,
            icon: '/icon.svg',
            tag: `wicket-${ball.seq}`,
          });
        } catch {
          // ignore
        }
      }
    },
    [wicketAlerts, showToast],
  );

  // Realtime WebSocket hub with seq-based replay
  const { status: wsStatus, replayedCount } = useMatchSocket({
    matchId,
    token: auth.token,
    onSnapshot: (snap) => {
      if (snap.scorecard) setScorecard(snap.scorecard);
      if (typeof snap.viewers === 'number') setViewers(snap.viewers);
    },
    onBall: (ball, nextScorecard, isReplay) => {
      setBalls((prev) => {
        if (prev.some((b) => b.seq === ball.seq)) return prev;
        const merged = [ball, ...prev];
        return merged.sort((a, b) => b.seq - a.seq).slice(0, 60);
      });
      if (nextScorecard) setScorecard(nextScorecard);
      if (!isReplay && soundFx) {
        playBallSound(ball);
      }
      if (!isReplay && ball.isWicket) {
        notifyWicket(ball, nextScorecard);
      }
    },
    onCommentary: ({ seq, commentary, commentarySource }) => {
      setBalls((prev) =>
        prev.map((b) => (b.seq === seq ? { ...b, commentary, commentarySource } : b)),
      );
    },
    onChat: (message) => {
      setChatMessages((prev) => {
        if (prev.some((m) => m.id === message.id)) return prev;
        return [...prev.slice(-99), message];
      });
    },
    onLeaderboard: (msg) => {
      if (Array.isArray(msg.leaderboard)) {
        setLeaderboard(msg.leaderboard);
      }
      if (auth.token) {
        api
          .myPredictions(matchId, auth.token)
          .then((r) => setMyPredictions(r.predictions || []))
          .catch(() => {});
      }
    },
    onInningsSummary: (summary) => {
      setInningsSummaries((prev) => {
        if (prev.some((s) => s.innings === summary.innings)) return prev;
        return [...prev, summary];
      });
      showToast(`Innings ${summary.innings} AI summary ready!`, 'info');
    },
    onMatchCycle: (msg) => {
      if (msg.scorecard) setScorecard(msg.scorecard);
      setInningsSummaries([]);
      showToast(`New match cycle #${msg.cycle} started!`, 'info');
    },
    onViewers: (count) => {
      if (typeof count === 'number') setViewers(count);
    },
    onReaction: (reaction) => {
      setFloatingReactions((prev) => [...prev.slice(-7), reaction]);
      setTimeout(() => {
        setFloatingReactions((prev) => prev.filter((r) => r.id !== reaction.id));
      }, 2500);
    },
    onPoll: (updated) => {
      setPoll((prev) => ({
        ...updated,
        myVote: prev?.pollId === updated.pollId ? prev.myVote : null,
      }));
    },
  });

  const handleToggleAlerts = async () => {
    if (!('Notification' in window)) {
      showToast('Browser notifications are not supported here.', 'info');
      return;
    }
    if (wicketAlerts) {
      setWicketAlerts(false);
      showToast('Wicket push alerts muted.', 'info');
      return;
    }
    const perm =
      Notification.permission === 'granted'
        ? 'granted'
        : await Notification.requestPermission();
    if (perm === 'granted') {
      setWicketAlerts(true);
      showToast('Wicket push alerts enabled!', 'ok');
    } else {
      showToast('Notification permission denied — showing in-app alerts.', 'info');
    }
  };

  const handleAuthSuccess = (token, user) => {
    setStoredAuth(token, user);
    setAuth({ token, user });
    showToast(`Welcome, ${user.name}!`, 'ok');
  };

  const handleLogout = () => {
    setStoredAuth(null, null);
    setAuth({ token: null, user: null });
    setMyPredictions([]);
    showToast('Signed out.', 'info');
  };

  const connectionBadge = {
    live: { label: 'Live', cls: 'text-emerald-300 bg-emerald-500/15 border-emerald-500/30', dot: 'bg-emerald-400 animate-live-dot' },
    connecting: { label: 'Connecting', cls: 'text-sky-300 bg-sky-500/15 border-sky-500/30', dot: 'bg-sky-400 animate-pulse' },
    reconnecting: { label: 'Catching up', cls: 'text-amber-300 bg-amber-500/15 border-amber-500/30', dot: 'bg-amber-400 animate-pulse' },
    offline: { label: 'Offline', cls: 'text-red-300 bg-red-500/15 border-red-500/30', dot: 'bg-red-400' },
  }[wsStatus];

  return (
    <div className="min-h-screen bg-[#090e1a] text-slate-100 flex flex-col">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#090e1a]/90 backdrop-blur-md">
        <div className="mx-auto max-w-6xl px-3 sm:px-4 h-14 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-slate-950 font-black text-sm shadow-lg shadow-emerald-500/20 shrink-0">
              KB
            </div>
            <div className="min-w-0 hidden sm:block">
              <div className="text-sm font-extrabold tracking-tight text-white leading-none">
                Krikbuzz <span className="text-emerald-400">Live</span>
              </div>
              <div className="text-[10px] text-slate-500 leading-tight mt-0.5">
                Real-time AI Match Centre
              </div>
            </div>

            {matches.length > 0 && (
              <select
                aria-label="Select match"
                value={matchId}
                onChange={(e) => setMatchId(e.target.value)}
                className="ml-1 max-w-[140px] sm:max-w-[180px] rounded-xl border border-slate-700/80 bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-100 focus:border-emerald-400 focus:outline-none truncate"
              >
                {matches.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.shortTitle} ({m.id})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span
              className={`hidden md:inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${connectionBadge.cls}`}
              title="WebSocket connection status"
            >
              <span className={`h-1.5 w-1.5 rounded-full ${connectionBadge.dot}`} />
              {connectionBadge.label}
            </span>

            <button
              type="button"
              onClick={() => {
                if (!soundFx) unlockAudio();
                setSoundFx((v) => !v);
                showToast(!soundFx ? 'Stadium sound FX enabled!' : 'Sound FX muted.', 'info');
              }}
              aria-label={soundFx ? 'Mute sound effects' : 'Enable sound effects'}
              title="Stadium sound FX for 4s, 6s & wickets"
              className={`rounded-xl border p-2 transition-colors ${
                soundFx
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-100'
              }`}
            >
              {soundFx ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={handleToggleAlerts}
              aria-label={wicketAlerts ? 'Disable wicket push alerts' : 'Enable wicket push alerts'}
              title="Wicket push notifications"
              className={`rounded-xl border p-2 transition-colors ${
                wicketAlerts
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-100'
              }`}
            >
              {wicketAlerts ? <Bell className="h-4 w-4" /> : <BellOff className="h-4 w-4" />}
            </button>

            {auth.user ? (
              <div className="flex items-center gap-1.5">
                <div className="hidden sm:flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs">
                  <User className="h-3.5 w-3.5 text-emerald-400" />
                  <span className="font-semibold text-slate-200 max-w-[110px] truncate">{auth.user.name}</span>
                  {auth.user.role === 'admin' && (
                    <span className="rounded bg-amber-500/20 px-1 py-0.5 text-[9px] font-bold uppercase text-amber-300">
                      Admin
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  aria-label="Sign out"
                  title="Sign out"
                  className="rounded-xl border border-slate-800 bg-slate-900 p-2 text-slate-400 hover:text-red-300 hover:border-red-500/30 transition-colors"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAuthOpen(true)}
                className="rounded-xl bg-emerald-500 hover:bg-emerald-400 px-3 py-1.5 text-xs font-bold text-slate-950 transition-colors"
              >
                Sign In
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 mx-auto w-full max-w-6xl px-3 sm:px-4 pt-4 pb-24 lg:pb-8 space-y-4">
        {/* Offline / Cache Notice */}
        {(usingCache || wsStatus === 'offline') && (
          <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200 flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <WifiOff className="h-4 w-4 shrink-0 text-amber-400" />
              Offline mode — showing last cached scorecard
              {cacheSavedAt ? ` (${new Date(cacheSavedAt).toLocaleTimeString()})` : ''}.
            </span>
            <button
              type="button"
              onClick={() => loadMatchData(matchId, auth.token)}
              className="inline-flex items-center gap-1 rounded-lg bg-amber-500/20 px-2 py-1 font-semibold hover:bg-amber-500/30"
            >
              <RefreshCw className="h-3 w-3" /> Retry
            </button>
          </div>
        )}

        {error && !scorecard && (
          <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-6 text-center text-sm text-red-200">
            <p>{error}</p>
            <button
              type="button"
              onClick={() => loadMatchData(matchId, auth.token)}
              className="mt-3 rounded-xl bg-red-500/20 hover:bg-red-500/30 px-4 py-2 text-xs font-semibold"
            >
              Retry
            </button>
          </div>
        )}

        {/* Toast */}
        {toast && (
          <div
            role="status"
            aria-live="assertive"
            className={`fixed top-16 right-4 z-40 max-w-xs rounded-xl border px-3.5 py-2.5 text-xs font-semibold shadow-xl backdrop-blur-md transition-all ${
              toast.tone === 'wicket'
                ? 'border-red-500/50 bg-red-950/90 text-red-100'
                : toast.tone === 'ok'
                  ? 'border-emerald-500/40 bg-emerald-950/90 text-emerald-100'
                  : 'border-slate-700 bg-slate-900/95 text-slate-200'
            }`}
          >
            {toast.text}
          </div>
        )}

        {/* Hero Scoreboard */}
        <Scoreboard
          match={activeMatch}
          scorecard={scorecard}
          inningsSummaries={inningsSummaries}
          viewers={viewers}
        />

        {/* Admin controls when logged in as admin */}
        {auth.user?.role === 'admin' && (
          <AdminPanel
            matchId={matchId}
            token={auth.token}
            simPaused={activeMatch?.simPaused}
            onRefreshMatch={() => loadMatchData(matchId, auth.token)}
          />
        )}

        {/* Broadcast Layout: Left main tabs, Right sticky chat on desktop */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-8 space-y-4">
            {/* Desktop tab bar */}
            <nav aria-label="Match sections" className="hidden lg:flex items-center gap-1.5 rounded-2xl border border-slate-800 bg-slate-900/60 p-1.5">
              {DESKTOP_TABS.map((t) => {
                const Icon = t.icon;
                const active = activeTab === t.id || (activeTab === 'chat' && t.id === 'feed');
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveTab(t.id)}
                    className={`flex-1 inline-flex items-center justify-center gap-2 rounded-xl py-2 px-3 text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-emerald-500 text-slate-950 shadow-sm'
                        : 'text-slate-300 hover:bg-slate-800/70'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {t.label}
                  </button>
                );
              })}
            </nav>

            {loading && !scorecard ? (
              <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-8 text-center text-sm text-slate-400">
                <Activity className="mx-auto h-6 w-6 animate-pulse text-emerald-400 mb-2" />
                Loading live match feed…
              </div>
            ) : (
              <>
                {(activeTab === 'feed' || (activeTab === 'chat' && typeof window !== 'undefined' && window.innerWidth >= 1024)) && (
                  <BallFeed balls={balls} replayedCount={replayedCount} />
                )}
                {activeTab === 'scorecard' && <ScorecardTable scorecard={scorecard} />}
                {activeTab === 'charts' && <AnalyticsPanel scorecard={scorecard} match={activeMatch} />}
                {activeTab === 'predict' && (
                  <PredictionsPanel
                    matchId={matchId}
                    scorecard={scorecard}
                    user={auth.user}
                    token={auth.token}
                    myPredictions={myPredictions}
                    leaderboard={leaderboard}
                    onPredictionCreated={(pred) =>
                      setMyPredictions((prev) => [pred, ...prev])
                    }
                    onOpenAuth={() => setAuthOpen(true)}
                  />
                )}
                {activeTab === 'ask' && <AskMatchPanel matchId={matchId} token={auth.token} />}
                {/* Mobile-only chat view */}
                {activeTab === 'chat' && (
                  <div className="lg:hidden space-y-3">
                    <ReactionsBar
                      matchId={matchId}
                      token={auth.token}
                      user={auth.user}
                      floatingReactions={floatingReactions}
                      poll={poll}
                      onPollUpdate={setPoll}
                      onOpenAuth={() => setAuthOpen(true)}
                    />
                    <ChatPanel
                      matchId={matchId}
                      messages={chatMessages}
                      user={auth.user}
                      token={auth.token}
                      onOpenAuth={() => setAuthOpen(true)}
                    />
                  </div>
                )}
              </>
            )}
          </div>

          {/* Desktop sticky live chat + crowd pulse & poll */}
          <aside className="hidden lg:block lg:col-span-4 lg:sticky lg:top-[72px] space-y-3">
            <ReactionsBar
              matchId={matchId}
              token={auth.token}
              user={auth.user}
              floatingReactions={floatingReactions}
              poll={poll}
              onPollUpdate={setPoll}
              onOpenAuth={() => setAuthOpen(true)}
            />
            <ChatPanel
              matchId={matchId}
              messages={chatMessages}
              user={auth.user}
              token={auth.token}
              onOpenAuth={() => setAuthOpen(true)}
            />
          </aside>
        </div>
      </main>

      {/* Mobile bottom tab bar */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-slate-800/90 bg-[#090e1a]/95 backdrop-blur-md pb-safe"
      >
        <div className="grid grid-cols-6 px-1 pt-1.5 pb-1">
          {MOBILE_TABS.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl text-[10px] font-semibold transition-colors ${
                  active ? 'text-emerald-400' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className={`h-4 w-4 ${active ? 'scale-110 transition-transform' : ''}`} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onAuthSuccess={handleAuthSuccess}
      />
    </div>
  );
}
