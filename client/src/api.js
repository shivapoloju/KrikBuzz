const TOKEN_KEY = 'krikbuzz_token';
const USER_KEY = 'krikbuzz_user';
const CACHE_PREFIX = 'krikbuzz_cache_';

export function getStoredAuth() {
  try {
    const token = localStorage.getItem(TOKEN_KEY);
    const userRaw = localStorage.getItem(USER_KEY);
    if (!token || !userRaw) return { token: null, user: null };
    return { token, user: JSON.parse(userRaw) };
  } catch {
    return { token: null, user: null };
  }
}

export function setStoredAuth(token, user) {
  if (token && user) {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  } else {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  }
}

export function cacheMatchData(matchId, payload) {
  try {
    localStorage.setItem(`${CACHE_PREFIX}${matchId}`, JSON.stringify({ savedAt: Date.now(), ...payload }));
  } catch {
    // storage full
  }
}

export function getCachedMatchData(matchId) {
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${matchId}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

async function request(path, { method = 'GET', body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const err = new Error(data?.reason || data?.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export const api = {
  health: () => request('/api/health'),
  signup: (payload) => request('/api/auth/signup', { method: 'POST', body: payload }),
  login: (payload) => request('/api/auth/login', { method: 'POST', body: payload }),
  me: (token) => request('/api/auth/me', { token }),
  listMatches: () => request('/api/matches'),
  getMatch: (id) => request(`/api/matches/${encodeURIComponent(id)}`),
  getBalls: (id, since = 0) => request(`/api/matches/${encodeURIComponent(id)}/balls?since=${since}`),
  submitPrediction: (id, payload, token) =>
    request(`/api/matches/${encodeURIComponent(id)}/predictions`, { method: 'POST', body: payload, token }),
  myPredictions: (id, token) =>
    request(`/api/matches/${encodeURIComponent(id)}/predictions/me`, { token }),
  getLeaderboard: (id) => request(`/api/matches/${encodeURIComponent(id)}/leaderboard`),
  getChat: (id, limit = 60) => request(`/api/matches/${encodeURIComponent(id)}/chat?limit=${limit}`),
  sendChat: (id, text, token) =>
    request(`/api/matches/${encodeURIComponent(id)}/chat`, { method: 'POST', body: { text }, token }),
  askMatch: (id, question, token) =>
    request(`/api/matches/${encodeURIComponent(id)}/ask`, { method: 'POST', body: { question }, token }),
  simulate: (id, payload, token) =>
    request(`/api/matches/${encodeURIComponent(id)}/simulate`, { method: 'POST', body: payload, token }),
  sendReaction: (id, emoji, token) =>
    request(`/api/matches/${encodeURIComponent(id)}/reactions`, { method: 'POST', body: { emoji }, token }),
  getPoll: (id, token) =>
    request(`/api/matches/${encodeURIComponent(id)}/poll`, { token }),
  votePoll: (id, optionId, token) =>
    request(`/api/matches/${encodeURIComponent(id)}/poll/vote`, { method: 'POST', body: { optionId }, token }),
};
