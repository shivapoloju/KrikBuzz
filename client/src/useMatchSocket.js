import { useEffect, useRef, useState } from 'react';

/**
 * Reconnecting WebSocket hook that tracks lastSeq so zero balls are ever missed
 * across network drops or page reloads.
 */
export function useMatchSocket({
  matchId,
  token,
  onSnapshot,
  onBall,
  onCommentary,
  onChat,
  onLeaderboard,
  onInningsSummary,
  onMatchCycle,
  onViewers,
  onReaction,
  onPoll,
}) {
  const [status, setStatus] = useState('connecting'); // connecting | live | reconnecting | offline
  const [lastSeq, setLastSeq] = useState(0);
  const [replayedCount, setReplayedCount] = useState(0);

  const lastSeqRef = useRef(0);
  const retryRef = useRef(0);
  const timerRef = useRef(null);
  const wsRef = useRef(null);
  const callbacksRef = useRef({});

  callbacksRef.current = {
    onSnapshot,
    onBall,
    onCommentary,
    onChat,
    onLeaderboard,
    onInningsSummary,
    onMatchCycle,
    onViewers,
    onReaction,
    onPoll,
  };

  useEffect(() => {
    // Reset seq tracking when switching matches
    lastSeqRef.current = 0;
    setLastSeq(0);
    setReplayedCount(0);
  }, [matchId]);

  useEffect(() => {
    if (!matchId) return;
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      if (!navigator.onLine) {
        setStatus('offline');
        return;
      }

      setStatus(retryRef.current > 0 ? 'reconnecting' : 'connecting');

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const params = new URLSearchParams({
        matchId,
        since: String(lastSeqRef.current || 0),
      });
      if (token) params.set('token', token);
      const url = `${proto}//${window.location.host}/ws?${params.toString()}`;

      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        if (disposed) {
          ws.close();
          return;
        }
        retryRef.current = 0;
        setStatus('live');
      };

      ws.onmessage = (event) => {
        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }
        const cb = callbacksRef.current;

        switch (msg.type) {
          case 'snapshot':
            cb.onSnapshot?.(msg);
            break;
          case 'ball': {
            const ball = msg.ball || msg;
            if (typeof ball.seq === 'number' && ball.seq > lastSeqRef.current) {
              lastSeqRef.current = ball.seq;
              setLastSeq(ball.seq);
            }
            cb.onBall?.(ball, msg.scorecard, Boolean(msg.isReplay));
            break;
          }
          case 'replay_complete':
            if (typeof msg.lastSeq === 'number' && msg.lastSeq > lastSeqRef.current) {
              lastSeqRef.current = msg.lastSeq;
              setLastSeq(msg.lastSeq);
            }
            if (msg.replayedCount > 0) {
              setReplayedCount(msg.replayedCount);
            }
            break;
          case 'commentary':
            cb.onCommentary?.(msg);
            break;
          case 'chat':
            if (msg.message) cb.onChat?.(msg.message);
            break;
          case 'leaderboard':
            cb.onLeaderboard?.(msg);
            break;
          case 'innings_summary':
            if (msg.summary) cb.onInningsSummary?.(msg.summary);
            break;
          case 'match_cycle':
            cb.onMatchCycle?.(msg);
            break;
          case 'viewers':
            cb.onViewers?.(msg.count);
            break;
          case 'reaction':
            if (msg.reaction) cb.onReaction?.(msg.reaction);
            break;
          case 'poll':
            if (msg.poll) cb.onPoll?.(msg.poll);
            break;
          default:
            break;
        }
      };

      ws.onclose = () => {
        if (disposed) return;
        if (!navigator.onLine) {
          setStatus('offline');
          return;
        }
        setStatus('reconnecting');
        const delay = Math.min(8000, 700 * 1.5 ** retryRef.current);
        retryRef.current += 1;
        timerRef.current = setTimeout(connect, delay);
      };

      ws.onerror = () => {
        try {
          ws.close();
        } catch {
          // ignore
        }
      };
    };

    const handleOnline = () => {
      retryRef.current = 0;
      clearTimeout(timerRef.current);
      connect();
    };
    const handleOffline = () => {
      setStatus('offline');
      wsRef.current?.close();
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    connect();

    return () => {
      disposed = true;
      clearTimeout(timerRef.current);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      wsRef.current?.close();
    };
  }, [matchId, token]);

  return { status, lastSeq, replayedCount };
}
