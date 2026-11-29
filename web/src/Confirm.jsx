import { useEffect, useLayoutEffect, useRef, useState } from 'react';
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
// The modal in front: the last one opened that is still open. DOM order isn't top-layer order, so keep our own stack.
const modals = [];
if (typeof HTMLDialogElement !== 'undefined' && !HTMLDialogElement.prototype.showModal.crewTracked) {
  const show = HTMLDialogElement.prototype.showModal;
  HTMLDialogElement.prototype.showModal = function (...a) {
    show.apply(this, a);
    const i = modals.indexOf(this);
    if (i >= 0) modals.splice(i, 1);
    modals.push(this);
  };
  HTMLDialogElement.prototype.showModal.crewTracked = true;
}
export function topModal() {
  for (let i = modals.length - 1; i >= 0; i--) {
    const d = modals[i];
    if (d.isConnected && d.open && d.matches(':modal')) return d;
    modals.splice(i, 1);
  }
  return null;
}
// A toast goes after a few seconds; { sticky: true } keeps it (with a Dismiss button) for something the person must act on.
export const toast = (text, { sticky = false } = {}) => window.dispatchEvent(new CustomEvent('crew:toast', { detail: { text, sticky } }));
export function Toasts() {
  const [list, setList] = useState([]);
  // An open modal makes the rest of the page inert, so a toast raised under one goes inside it to be seen and heard.
  const [host, setHost] = useState(null);
  useEffect(() => {
    const on = (e) => {
      const id = Math.random();
      setHost(topModal() || null);
      const { text, sticky } = typeof e.detail === 'string' ? { text: e.detail } : e.detail;
      setList((l) => [...l.slice(-2), { id, text, sticky }]);
      if (!sticky) setTimeout(() => setList((l) => l.filter((t) => t.id !== id)), 4000);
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
    const gone = () => setHost(topModal());
    host.addEventListener('close', gone);
    return () => host.removeEventListener('close', gone);
  }, [host]);
  const live = host?.isConnected && host.open ? host : null;
  // Never sit on top of what has keyboard focus (WCAG 2.4.11): if the toasts would cover it, move them to the top edge.
  const boxRef = useRef(null);
  const [dodge, setDodge] = useState(false);
  useLayoutEffect(() => {
    const check = () => {
      const b = boxRef.current;
      const a = document.activeElement;
      if (!b || !a || a === document.body || !list.length) return setDodge(false);
      if (b.contains(a)) return; // its own Dismiss button
      b.classList.remove('dodge');
      const r = b.getBoundingClientRect();
      const f = a.getBoundingClientRect();
      const hit = r.left < f.right && f.left < r.right && r.top < f.bottom && f.top < r.bottom;
      b.classList.toggle('dodge', hit);
      setDodge(hit);
    };
    check();
    document.addEventListener('focusin', check);
    return () => document.removeEventListener('focusin', check);
  }, [list, live]);
  // Inside a dialog its own Announcer (always there, so screen readers notice the change) reads the toast out.
  const box = (
    <div ref={boxRef} className={`toasts${dodge ? ' dodge' : ''}`} {...(live ? { 'aria-hidden': true } : { role: 'status', 'aria-live': 'polite' })}>
      {list.map((t) => (
        <div key={t.id} className={`toast${t.sticky ? ' sticky' : ''}`}>
          {t.text}
          {t.sticky && (
            <button className="ghost small" onClick={() => setList((l) => l.filter((x) => x.id !== t.id))}>
              Dismiss
            </button>
          )}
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
      const top = topModal();
      if (mine && mine === top) {
        // Clear first, so the same words twice in a row are still a change and get read out.
        setText('');
        setTimeout(() => setText(typeof e.detail === 'string' ? e.detail : e.detail.text), 50);
      }
    };
    window.addEventListener('crew:toast', on);
    return () => window.removeEventListener('crew:toast', on);
  }, []);
  return (
    <div ref={ref} className="sr-only" role="status" aria-live="polite">
      {text}
    </div>
  );
}

// After a row is removed from a list, put focus on the row that took its place (or the one above it),
// instead of letting it fall back to the top of the drawer. Call it from onConfirm, while the Yes button has focus.
export function refocusAfterRemove(fallback) {
  const li = document.activeElement?.closest('li');
  const list = li?.parentElement;
  if (!list) return;
  const idx = [...list.children].indexOf(li);
  const lost = () => {
    const a = document.activeElement;
    return !a || a === document.body || a.matches('[tabindex="-1"]');
  };
  const tick = (n) => {
    if (li.isConnected && n < 40) return setTimeout(() => tick(n + 1), 100);
    if (li.isConnected || !lost()) return;
    const rows = list.isConnected ? [...list.children] : [];
    const next = rows[Math.min(idx, rows.length - 1)];
    (next?.querySelector('button') || fallback?.())?.focus();
  };
  tick(0);
}
