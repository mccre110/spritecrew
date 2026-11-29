// The crew token arrives once as ?token=... in the link the server prints, then lives in localStorage.
const params = new URLSearchParams(location.search);
if (params.get('token')) {
  localStorage.setItem('crewToken', params.get('token'));
  params.delete('token');
  history.replaceState(null, '', location.pathname + (params.size ? `?${params}` : '') + location.hash);
}
const tz = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
};
const token = () => localStorage.getItem('crewToken') || '';

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

// A request that never reached the server says so in plain words, wherever it was made.
// Teammates deleted from this tab: their link going stale is expected, not news.
export const deletedHere = new Set();
export const OFFLINE = "Can't reach Spritecrew. Check your connection and try again.";
// After a request fails to reach the server, the next one that does tells the app it's back (crew:online).
let unreachable = false;
async function call(url, init = {}) {
  let r;
  try {
    r = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json', 'X-Crew-Token': token(), ...init.headers } });
  } catch {
    unreachable = true;
    throw new ApiError(OFFLINE, 0);
  }
  if (unreachable) {
    unreachable = false;
    window.dispatchEvent(new Event('crew:online'));
  }
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(b.error || r.statusText, r.status);
  return b;
}
const post = (url, body) => call(url, { method: 'POST', body: JSON.stringify(body || {}) });

export const api = {
  config: () => call('/api/config'),
  changelog: () => call('/api/changelog'),
  settings: () => call('/api/settings'),
  saveSettings: (keys) => call('/api/settings', { method: 'PUT', body: JSON.stringify({ keys }) }),
  marketplace: () => call('/api/marketplace'),
  registries: () => call('/api/registries'),
  addRegistry: (url) => post('/api/registries', { url }),
  removeRegistry: (url) => call('/api/registries', { method: 'DELETE', body: JSON.stringify({ url }) }),
  connectorCatalog: () => call('/api/connectors/catalog'),
  addConnector: (body) => post('/api/connectors', body),
  refreshConnectors: (provider) => post('/api/connectors/refresh', { provider }),
  lockConnector: (id) => post(`/api/connectors/${encodeURIComponent(id)}/lock`),
  terminalUrl: (id, cols, rows) => {
    const u = new URL(`/api/bots/${id}/terminal`, location.href);
    u.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    u.search = new URLSearchParams({ token: token(), cols, rows });
    return u.href;
  },
  desktopUrl: (id) => {
    const u = new URL(`/api/bots/${id}/desktop`, location.href);
    u.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    u.search = new URLSearchParams({ token: token() });
    return u.href;
  },
  setDesktop: (id, enabled) => post(`/api/bots/${id}/desktop`, { enabled }),
  bots: () => call('/api/bots'),
  createBot: (b) => post('/api/bots', b),
  deleteBot: (id) => (deletedHere.add(id), call(`/api/bots/${id}`, { method: 'DELETE' })),
  exportBot: (id) => call(`/api/bots/${id}/export`),
  messages: (id) => call(`/api/bots/${id}/messages`),
  send: (id, text) => post(`/api/bots/${id}/messages`, { text, tz: tz() }),
  updateBot: (id, patch) => call(`/api/bots/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  prefs: () => call('/api/prefs'),
  setPrefs: (p) => call('/api/prefs', { method: 'PUT', body: JSON.stringify(p) }),
  groups: () => call('/api/groups'),
  createGroup: (g) => post('/api/groups', g),
  updateGroup: (id, patch) => call(`/api/groups/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  deleteGroup: (id) => (deletedHere.add(id), call(`/api/groups/${id}`, { method: 'DELETE' })),
  groupMessages: (id) => call(`/api/groups/${id}/messages`),
  postGroup: (id, text) => post(`/api/groups/${id}/messages`, { text, tz: tz() }),
  activity: (days) => call(`/api/activity?days=${days}`),
  room: () => call('/api/room/messages'),
  postRoom: (text) => post('/api/room/messages', { text, tz: tz() }),
  setConnectors: (id, connectors) => call(`/api/bots/${id}/connectors`, { method: 'PUT', body: JSON.stringify({ connectors }) }),
  addRule: (id, rule) => post(`/api/bots/${id}/rules`, rule),
  deleteRule: (id, rid) => call(`/api/bots/${id}/rules/${rid}`, { method: 'DELETE' }),
  preview: (id) => call(`/api/bots/${id}/preview`),
  setPreviewPublic: (id, on) => post(`/api/bots/${id}/preview`, { public: on }),
  setPreviewPort: (id, port) => call(`/api/bots/${id}/preview-port`, { method: 'PUT', body: JSON.stringify({ port }) }),
  memory: (id) => call(`/api/bots/${id}/memory`),
  saveMemory: (id, text) => call(`/api/bots/${id}/memory`, { method: 'PUT', body: JSON.stringify({ text }) }),
  checkpoints: (id) => call(`/api/bots/${id}/checkpoints`),
  checkpoint: (id, comment) => post(`/api/bots/${id}/checkpoints`, { comment }),
  restore: (id, cid) => post(`/api/bots/${id}/checkpoints/${encodeURIComponent(cid)}/restore`),
  routines: (id) => call(`/api/bots/${id}/routines`),
  addRoutine: (id, r) => post(`/api/bots/${id}/routines`, r),
  updateRoutine: (id, rid, patch) => call(`/api/bots/${id}/routines/${rid}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  deleteRoutine: (id, rid) => call(`/api/bots/${id}/routines/${rid}`, { method: 'DELETE' }),
  runRoutine: (id, rid) => post(`/api/bots/${id}/routines/${rid}/run`),
  stop: (id) => post(`/api/bots/${id}/stop`),
  decide: (id, mid, decision, note) => post(`/api/bots/${id}/approvals/${mid}`, { decision, note }),
  // onOpen fires on every (re)connect so the app can resync anything it missed.
  // A crew:reconnect event (the offline bar's Retry now) drops the stream and opens a fresh one right away.
  events(onEvent, onOpen, onDown) {
    let es;
    const open = () => {
      es?.close();
      es = new EventSource(`/api/events?token=${encodeURIComponent(token())}`);
      es.onmessage = (e) => onEvent(JSON.parse(e.data));
      es.onopen = () => onOpen?.();
      es.onerror = () => onDown?.();
    };
    open();
    window.addEventListener('crew:reconnect', open);
    return () => {
      window.removeEventListener('crew:reconnect', open);
      es.close();
    };
  },
};
