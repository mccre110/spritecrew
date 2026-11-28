const j = async (r) => { const b = await r.json(); if (!r.ok) throw new Error(b.error || r.statusText); return b; };
const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }).then(j);

export const api = {
  config: () => fetch('/api/config').then(j),
  marketplace: () => fetch('/api/marketplace').then(j),
  bots: () => fetch('/api/bots').then(j),
  createBot: (b) => post('/api/bots', b),
  deleteBot: (id) => fetch(`/api/bots/${id}`, { method: 'DELETE' }).then(j),
  messages: (id) => fetch(`/api/bots/${id}/messages`).then(j),
  send: (id, text) => post(`/api/bots/${id}/messages`, { text }),
  stop: (id) => post(`/api/bots/${id}/stop`),
  decide: (id, mid, decision, note) => post(`/api/bots/${id}/approvals/${mid}`, { decision, note }),
  events: (onEvent) => {
    const es = new EventSource('/api/events');
    es.onmessage = (e) => onEvent(JSON.parse(e.data));
    return () => es.close();
  },
};
