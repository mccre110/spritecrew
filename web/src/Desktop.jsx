import { useEffect, useRef, useState } from 'react';
import RFB from '@novnc/novnc';
import { Maximize, RotateCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { dot } from '@/lib/styles';
import { cn } from '@/lib/utils';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Kbd } from '@/components/ui/kbd';
import { api } from './api.js';

// A teammate's screen, over VNC through the crew server (token-guarded, never the Sprite's public URL).
// Watch is view-only; Take control sends your mouse and keyboard. Stays connected while you switch tabs.
export default function Desktop({ bot, active, onLeave }) {
  const host = useRef(null);
  const box = useRef(null);
  const rfb = useRef(null);
  const [state, setState] = useState('connecting'); // connecting | open | closed
  const [reason, setReason] = useState('');
  const [control, setControl] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [err, setErr] = useState('');
  const ready = bot.desktop?.state === 'ready';
  const leave = useRef(onLeave);
  leave.current = onLeave;

  // In control, the screen takes every key, so F6 is the way out for keyboard users (like the terminal).
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const k = (e) => {
      if (e.key !== 'F6') return;
      e.preventDefault();
      e.stopPropagation();
      // Leaving hands control back, so Take control works again next time.
      setControl(false);
      leave.current?.();
    };
    el.addEventListener('keydown', k, true);
    return () => el.removeEventListener('keydown', k, true);
  }, [ready]);

  useEffect(() => {
    if (!ready) return;
    setState('connecting');
    setReason('');
    let r;
    try {
      r = new RFB(host.current, api.desktopUrl(bot.id), { wsProtocols: ['binary'] });
    } catch (x) {
      setState('closed');
      setReason(x.message);
      return;
    }
    r.scaleViewport = true;
    r.background = '#100d0b';
    r.viewOnly = true;
    r.addEventListener('connect', () => setState('open'));
    r.addEventListener('disconnect', (e) => {
      setState('closed');
      setReason(e.detail?.clean ? '' : 'the connection dropped');
    });
    rfb.current = r;
    return () => {
      rfb.current = null;
      try {
        r.disconnect();
      } catch {
        /* already closed */
      }
    };
  }, [bot.id, ready, attempt]);

  // A hidden tab has no size, so rescale when it's shown again.
  useEffect(() => {
    if (active && rfb.current) rfb.current.scaleViewport = true;
  }, [active]);
  useEffect(() => {
    if (!rfb.current) return;
    rfb.current.viewOnly = !control;
    if (control) rfb.current.focus();
  }, [control, state]);

  if (bot.desktop?.state === 'installing')
    return (
      <div className="desktop-pane flex min-h-0 flex-1 flex-col bg-background">
        <div className="empty mx-auto flex max-w-lg flex-col gap-2 px-6 py-12 text-center text-muted-foreground" role="status">
          <p className="text-foreground">Setting up {bot.name}'s desktop…</p>
          <p className="text-sm">This installs a screen and a browser on {bot.name}'s computer. It can take a couple of minutes.</p>
        </div>
      </div>
    );
  if (bot.desktop?.state === 'error')
    return (
      <div className="desktop-pane flex min-h-0 flex-1 flex-col bg-background">
        <div className="empty mx-auto flex max-w-lg flex-col items-center gap-3 px-6 py-12 text-center">
          <p className="err text-sm text-destructive" role="alert">
            {bot.name}'s desktop isn't working: {err || bot.desktop.error || 'unknown error'}
          </p>
          <Button variant="secondary" onClick={() => api.setDesktop(bot.id, true).catch((x) => setErr(x.message))}>
            Try again
          </Button>
        </div>
      </div>
    );

  return (
    <div className="desktop-pane flex min-h-0 flex-1 flex-col bg-background" ref={box}>
      <div className="preview-bar flex min-w-0 flex-wrap items-center gap-2 border-b px-4 py-2 text-sm">
        <span className={dot({ tone: state === 'open' ? 'ok' : state === 'closed' ? 'bad' : 'idle' })} aria-hidden />
        <span role="status" id={`desk-status-${bot.id}`}>
          {state === 'open'
            ? control
              ? `You're in control of ${bot.name}'s screen`
              : `Watching ${bot.name}'s screen`
            : state === 'closed'
              ? `Disconnected${reason ? `: ${reason}` : ''}`
              : 'Connecting…'}
          {control && state === 'open' && (
            <span className="text-muted-foreground">
              {' '}
              <span className="fine-only coarse:hidden">
                · Press <Kbd>F6</Kbd> to leave the desktop.
              </span>
            </span>
          )}
        </span>
        <span className="flex-1" />
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          className="seg"
          aria-label="Desktop mode"
          value={control ? 'control' : 'watch'}
          onValueChange={(v) => v && setControl(v === 'control')}
        >
          <ToggleGroupItem value="watch" className="text-xs">
            Watch
          </ToggleGroupItem>
          <ToggleGroupItem value="control" className="text-xs" disabled={state !== 'open'}>
            Take control
          </ToggleGroupItem>
        </ToggleGroup>
        {state === 'closed' ? (
          <Button variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>
            <RotateCw aria-hidden /> Reconnect
          </Button>
        ) : (
          <Button variant="outline" size="sm" onClick={() => box.current?.requestFullscreen?.()} disabled={state !== 'open'} title="Full screen (Esc to leave)">
            <Maximize aria-hidden /> Full screen
          </Button>
        )}
      </div>
      {control && state === 'open' && (
        <div className="control-banner bg-primary px-3 py-1 text-center text-xs text-primary-foreground" aria-hidden>
          You're in control of {bot.name}'s screen · <Kbd className="bg-primary-foreground/20 text-primary-foreground">F6</Kbd> to leave
        </div>
      )}
      <div
        className={cn('desktop-host relative min-h-0 flex-1 overflow-hidden bg-black', control && 'in-control shadow-[inset_0_0_0_2px_var(--primary)]')}
        ref={host}
        role={control ? 'application' : 'img'}
        aria-label={control ? `${bot.name}'s desktop. You're in control; press F6 to leave.` : `${bot.name}'s desktop, watching`}
        aria-describedby={`desk-status-${bot.id}`}
        tabIndex={-1}
        onDoubleClick={() => !control && state === 'open' && setControl(true)}
        title={!control && state === 'open' ? 'Double-click, or press Take control, to use the mouse and keyboard' : undefined}
      />
    </div>
  );
}
