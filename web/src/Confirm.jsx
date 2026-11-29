import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

// The one way to confirm something you can't undo: the button turns into a question with
// "Yes, …" and "Keep", in place. Focus moves to Keep so Enter never deletes by accident.
export function ConfirmButton({ label, name, question, yes, onConfirm, disabled, className = 'ghost danger', small }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const keep = useRef(null);
  const first = useRef(null);
  const wasAsking = useRef(false);
  useEffect(() => {
    if (asking) keep.current?.focus();
    else if (wasAsking.current) first.current?.focus();
    wasAsking.current = asking;
  }, [asking]);
  const go = async () => {
    setBusy(true);
    try {
      await onConfirm();
    } finally {
      setBusy(false);
      setAsking(false);
    }
  };
  const size = small ? ' small' : '';
  if (!asking)
    return (
      <button type="button" ref={first} className={className + size} disabled={disabled} aria-label={name} onClick={() => setAsking(true)}>
        {label}
      </button>
    );
  return (
    <span
      className="confirm"
      role="group"
      aria-label={question}
      onKeyDown={(e) => {
        // Esc means Keep here, not "close the whole window".
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        setAsking(false);
      }}
    >
      <span className={small ? 'small' : ''}>{question}</span>
      <button type="button" className={'ghost danger' + size} disabled={busy} onClick={go}>
        {yes}
      </button>
      <button type="button" ref={keep} className={'ghost' + size} onClick={() => setAsking(false)}>
        Keep
      </button>
    </span>
  );
}

// A short-lived status line at the bottom of the screen: "Deleted Ada." Anyone can raise one.
export const toast = (text) => window.dispatchEvent(new CustomEvent('crew:toast', { detail: text }));
export function Toasts() {
  const [list, setList] = useState([]);
  // An open modal makes the rest of the page inert, so a toast raised under one goes inside it to be seen and heard.
  const [host, setHost] = useState(null);
  useEffect(() => {
    const on = (e) => {
      const id = Math.random();
      setHost([...document.querySelectorAll('dialog[open]')].filter((d) => d.matches(':modal')).at(-1) || null);
      setList((l) => [...l.slice(-2), { id, text: e.detail }]);
      setTimeout(() => setList((l) => l.filter((t) => t.id !== id)), 4000);
    };
    // Once the server answers again, drop the "can't reach" toasts; they no longer apply.
    const back = () => setList((l) => l.filter((t) => !/^Can't reach Spritecrew/.test(t.text)));
    window.addEventListener('crew:toast', on);
    window.addEventListener('crew:online', back);
    return () => {
      window.removeEventListener('crew:toast', on);
      window.removeEventListener('crew:online', back);
    };
  }, []);
  useEffect(() => {
    if (!host) return;
    const gone = () => setHost(null);
    host.addEventListener('close', gone);
    return () => host.removeEventListener('close', gone);
  }, [host]);
  const live = host?.isConnected && host.open ? host : null;
  // Inside a dialog its own Announcer (always there, so screen readers notice the change) reads the toast out.
  const box = (
    <div className="toasts" {...(live ? { 'aria-hidden': true } : { role: 'status', 'aria-live': 'polite' })}>
      {list.map((t) => (
        <div key={t.id} className="toast">
          {t.text}
        </div>
      ))}
    </div>
  );
  return live ? createPortal(box, live) : box;
}

// A screen-reader-only live region that sits in a dialog from the moment it opens, and speaks
// toasts raised while its dialog is the one in front.
export function Announcer() {
  const ref = useRef(null);
  const [text, setText] = useState('');
  useEffect(() => {
    const on = (e) => {
      const mine = ref.current?.closest('dialog');
      const top = [...document.querySelectorAll('dialog[open]')].filter((d) => d.matches(':modal')).at(-1);
      if (mine && mine === top) {
        // Clear first, so the same words twice in a row are still a change and get read out.
        setText('');
        setTimeout(() => setText(e.detail), 50);
      }
    };
    // Once the server answers again, drop the "can't reach" toasts; they no longer apply.
    const back = () => setList((l) => l.filter((t) => !/^Can't reach Spritecrew/.test(t.text)));
    window.addEventListener('crew:toast', on);
    window.addEventListener('crew:online', back);
    return () => {
      window.removeEventListener('crew:toast', on);
      window.removeEventListener('crew:online', back);
    };
  }, []);
  return (
    <div ref={ref} className="sr-only" role="status" aria-live="polite">
      {text}
    </div>
  );
}
