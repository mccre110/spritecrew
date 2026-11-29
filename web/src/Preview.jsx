import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';

// Live view of whatever the bot serves on its port (8080 on a Sprite, via the Sprite's URL).
export function Preview({ bot, active }) {
  const [p, setP] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [nonce, setNonce] = useState(0);
  const load = useCallback(
    () =>
      api.preview(bot.id).then(
        (x) => {
          setP(x);
          setErr('');
        },
        (x) => setErr(x.message),
      ),
    [bot.id],
  );

  // Check on open, when a turn ends, and every few seconds while nothing is up yet.
  useEffect(() => {
    if (active) load();
  }, [active, bot.status, load]);
  useEffect(() => {
    if (!active || p?.listening) return;
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [active, p?.listening, load]);

  const share = async (on) => {
    if (on && !confirm(`Make ${bot.name}'s app public? Anyone with the link can open it, without signing in.`)) return;
    setBusy(true);
    try {
      setP(await api.setPreviewPublic(bot.id, on));
    } catch (x) {
      setErr(x.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="preview-pane">
      <div className="preview-bar">
        <span className={`dot ${p?.listening ? 'ok' : 'idle'}`} aria-hidden />
        <span className="small" role="status">
          {!p ? 'Checking…' : p.listening ? `Serving on port ${p.port}` : `Nothing on port ${p.port} yet`}
        </span>
        {p?.url && (
          <code className="preview-url" title={p.url}>
            {p.url}
          </code>
        )}
        <span className="spacer" />
        {p?.canShare && (
          <label className="toggle" title={p.public ? 'Anyone with the link can open it' : 'Only signed-in Sprites users in your org can open it'}>
            <input type="checkbox" checked={!!p.public} disabled={busy} onChange={(e) => share(e.target.checked)} /> Public link
          </label>
        )}
        <button
          className="ghost"
          onClick={() => {
            setNonce((n) => n + 1);
            load();
          }}
        >
          Reload
        </button>
        {p?.url && (
          <a className="ghost button-link" href={p.url} target="_blank" rel="noreferrer">
            Open ↗
          </a>
        )}
      </div>
      {err && (
        <div className="err" role="alert">
          {err}
        </div>
      )}
      {p?.listening && p.url ? (
        <iframe
          key={nonce}
          title={`${bot.name}'s app`}
          src={p.url}
          className="preview-frame"
          sandbox="allow-scripts allow-forms allow-same-origin allow-popups allow-downloads"
        />
      ) : (
        p && (
          <div className="empty muted">
            <p>When {bot.name} builds something with a web page, it shows up here live.</p>
            <p className="small">
              Try asking: “Build a small dashboard of our open issues and serve it so I can see it.” Bots serve on <code>$PORT</code> ({p.port}).
            </p>
            {p.canShare && !p.public && (
              <p className="small">The Sprite's URL is private: you need to be signed in to Sprites in this browser, or turn on Public link.</p>
            )}
          </div>
        )
      )}
    </div>
  );
}
