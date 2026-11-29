import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';
import { RotateCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { dot } from '@/lib/styles';
import { ConfirmButton, toast } from './Confirm.jsx';

// Live view of whatever the bot serves on its Preview port (8080 on a Sprite unless changed in its settings, via the Sprite's URL).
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
    setBusy(true);
    try {
      setP(await api.setPreviewPublic(bot.id, on));
      toast(on ? 'Anyone with the link can open it now.' : 'The link is private again.');
    } catch (x) {
      setErr(x.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="preview-pane flex min-h-0 flex-1 flex-col bg-background">
      <div className="preview-bar flex min-w-0 flex-wrap items-center gap-2 border-b px-4 py-2 text-sm">
        <span className={dot({ tone: p?.listening ? 'ok' : 'idle' })} aria-hidden />
        <span role="status">{!p ? 'Checking…' : p.listening ? `Serving on port ${p.port}` : `Nothing on port ${p.port} yet`}</span>
        {p?.url && (
          <code className="preview-url min-w-0 truncate text-xs" title={p.url}>
            {p.url}
          </code>
        )}
        <span className="flex-1" />
        {p?.canShare &&
          (p.public ? (
            <Button variant="outline" size="sm" disabled={busy} onClick={() => share(false)}>
              Make link private
            </Button>
          ) : (
            <ConfirmButton
              small
              danger={false}
              label="Make link public"
              question="Anyone with the link can open it, without signing in."
              yes="Yes, make public"
              disabled={busy}
              onConfirm={() => share(true)}
            />
          ))}
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setNonce((n) => n + 1);
            load();
          }}
        >
          <RotateCw aria-hidden /> Reload
        </Button>
        {p?.url && (
          <Button variant="outline" size="sm" asChild>
            <a className="button-link text-foreground no-underline hover:no-underline" href={p.url} target="_blank" rel="noreferrer">
              Open ↗
            </a>
          </Button>
        )}
      </div>
      {err && (
        <div className="err text-sm text-destructive px-4 py-2" role="alert">
          {err}
        </div>
      )}
      {p?.listening && p.url ? (
        <iframe
          key={nonce}
          title={`${bot.name}'s app`}
          src={p.url}
          className="preview-frame min-h-0 w-full flex-1 border-0 bg-white"
          sandbox="allow-scripts allow-forms allow-same-origin allow-popups allow-downloads"
        />
      ) : (
        p && (
          <div className="empty mx-auto flex max-w-lg flex-col gap-2 px-6 py-12 text-center text-muted-foreground">
            <p className="text-foreground">When {bot.name} builds something with a web page, it shows up here live.</p>
            <p className="text-sm">
              Try asking: “Build a small dashboard of our open issues and serve it so I can see it.” {bot.name}'s app needs to listen on port {p.port}.
            </p>
            {p.canShare && !p.public && <p className="text-sm">The link is private: open it in a browser that's signed in to Sprites, or make it public.</p>}
          </div>
        )
      )}
    </div>
  );
}
