import { useEffect, useRef, useState } from 'react';
import RFB from '@novnc/novnc';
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
      <div className="desktop-pane">
        <div className="empty muted" role="status">
          <p>Setting up {bot.name}'s desktop…</p>
          <p className="small">This installs a screen and a browser on {bot.name}'s computer. It can take a couple of minutes.</p>
        </div>
      </div>
    );
  if (bot.desktop?.state === 'error')
    return (
      <div className="desktop-pane">
        <div className="empty">
          <p className="err" role="alert">
            {bot.name}'s desktop isn't working: {err || bot.desktop.error || 'unknown error'}
          </p>
          <button className="secondary" onClick={() => api.setDesktop(bot.id, true).catch((x) => setErr(x.message))}>
            Try again
          </button>
        </div>
      </div>
    );

  return (
    <div className="desktop-pane" ref={box}>
      <div className="preview-bar">
        <span className={`dot ${state === 'open' ? 'ok' : state === 'closed' ? 'bad' : 'idle'}`} aria-hidden />
        <span className="small" role="status" id={`desk-status-${bot.id}`}>
          {state === 'open'
            ? control
              ? `You're in control of ${bot.name}'s screen`
              : `Watching ${bot.name}'s screen`
            : state === 'closed'
              ? `Disconnected${reason ? `: ${reason}` : ''}`
              : 'Connecting…'}
          {control && state === 'open' && (
            <span className="muted">
              {' '}
              <span className="fine-only">
                · Press <kbd>F6</kbd> to leave the desktop.
              </span>
            </span>
          )}
        </span>
        <span className="spacer" />
        <div className="seg" role="group" aria-label="Desktop mode">
          <button className={!control ? 'on' : ''} aria-pressed={!control} onClick={() => setControl(false)}>
            Watch
          </button>
          <button className={control ? 'on' : ''} aria-pressed={control} onClick={() => setControl(true)} disabled={state !== 'open'}>
            Take control
          </button>
        </div>
        {state === 'closed' ? (
          <button className="ghost" onClick={() => setAttempt((n) => n + 1)}>
            Reconnect
          </button>
        ) : (
          <button className="ghost" onClick={() => box.current?.requestFullscreen?.()} disabled={state !== 'open'} title="Full screen (Esc to leave)">
            Full screen
          </button>
        )}
      </div>
      {control && state === 'open' && (
        <div className="control-banner" aria-hidden>
          You're in control of {bot.name}'s screen · <kbd>F6</kbd> to leave
        </div>
      )}
      <div
        className={`desktop-host${control ? ' in-control' : ''}`}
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
