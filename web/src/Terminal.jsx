import { useEffect, useRef, useState } from 'react';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { Button } from '@/components/ui/button';
import { dot } from '@/lib/styles';
import { Kbd } from '@/components/ui/kbd';
import { api } from './api.js';
import { clickedTabNow } from './Tabs.jsx';

// The terminal takes focus only when the person clicked its tab (see Tabs.jsx), so arrowing across
// the tabs never drops them into the shell, and a slow connection still focuses after a click.
const clickedTab = () => clickedTabNow('terminal');

// A real shell on the bot's machine. Stays connected while you flip between Chat and Terminal.
export default function Terminal({ bot, config, active, onLeave }) {
  const leave = useRef(onLeave);
  leave.current = onLeave;
  const host = useRef(null);
  const ctl = useRef(null);
  const [state, setState] = useState('connecting'); // connecting | open | closed
  const [reason, setReason] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const term = new XTerm({
      cursorBlink: true,
      // Lets screen readers read the output, not just the input line.
      screenReaderMode: true,
      fontSize: 13,
      scrollback: 5000,
      allowProposedApi: false,
      fontFamily: "ui-monospace, 'SF Mono', Menlo, monospace",
      theme: { background: '#100d0b', foreground: '#f1e9e1', cursor: '#c4b5fd', selectionBackground: '#7c3aed66' },
    });
    // The shell takes every key, Tab included, so F6 is the way out for keyboard users.
    term.attachCustomKeyEventHandler((e) => {
      if (e.key !== 'F6') return true;
      if (e.type === 'keydown') {
        e.preventDefault();
        leave.current?.();
      }
      return false;
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host.current);
    term.textarea?.setAttribute('aria-describedby', `term-hint-${bot.id}`);
    try {
      fit.fit();
    } catch {
      /* hidden */
    }
    setState('connecting');
    setReason('');
    const ws = new WebSocket(api.terminalUrl(bot.id, term.cols, term.rows));
    ws.binaryType = 'arraybuffer';
    const send = (o) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(o));
    };
    ws.onopen = () => {
      setState('open');
      // Only take focus if the person clicked their way here; arrowing across the tabs shouldn't drop them into the shell.
      if (clickedTab()) term.focus();
    };
    ws.onmessage = (e) => term.write(typeof e.data === 'string' ? e.data : new Uint8Array(e.data));
    ws.onclose = (e) => {
      setState('closed');
      setReason(e.reason || (e.code === 1006 ? 'connection lost' : ''));
    };
    const input = term.onData((d) => send({ t: 'i', d }));
    const resize = () => {
      try {
        fit.fit();
        send({ t: 'r', c: term.cols, r: term.rows });
      } catch {
        /* hidden */
      }
    };
    const ro = new ResizeObserver(resize);
    ro.observe(host.current);
    ctl.current = { term, resize };
    return () => {
      ro.disconnect();
      input.dispose();
      ws.close();
      term.dispose();
      ctl.current = null;
    };
  }, [bot.id, attempt]);

  useEffect(() => {
    if (active && ctl.current) {
      ctl.current.resize();
      if (clickedTab()) ctl.current.term.focus();
    }
  }, [active]);

  const where =
    config?.mode === 'sprites'
      ? `Sprite ${bot.spriteName}`
      : config?.mode === 'docker'
        ? `container ${bot.spriteName?.replace(/^docker:/, '')}`
        : 'a local folder (not sandboxed)';
  return (
    <div className="terminal group/term flex min-h-0 flex-1 flex-col">
      <div className="term-bar flex min-w-0 flex-wrap items-center gap-2 border-b px-4 py-2 text-sm">
        <span className={dot({ tone: state === 'open' ? 'ok' : state === 'closed' ? 'bad' : 'idle' })} aria-hidden />
        <span>{state === 'open' ? `Shell on ${where}` : state === 'closed' ? `Disconnected${reason ? `: ${reason}` : ''}` : 'Connecting…'}</span>
        <span className="text-muted-foreground" id={`term-hint-${bot.id}`}>
          {' '}
          · Press <Kbd>F6</Kbd> to leave the terminal.
          {bot.agent === 'claude' && (
            <>
              {' '}
              Run <code>claude</code> once here to sign {bot.name} in.
            </>
          )}
        </span>
        {state === 'closed' && (
          <Button variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>
            Reconnect
          </Button>
        )}
      </div>
      <div
        className="term-host min-h-0 flex-1 bg-black p-2 group-focus-within/term:shadow-[inset_0_0_0_2px_var(--ring)]"
        ref={host}
        role="region"
        aria-label={`Terminal on ${bot.name}`}
      />
    </div>
  );
}
