import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { Markdown, Inline } from './Markdown.jsx';
import { avatarStyle } from './colors.js';

const handle = (b) => b.name.replace(/\s+/g, '');
const initial = (n) => (n || '?').trim()[0]?.toUpperCase() || '?';

// A group chat (the crew room is the first one). @mention members to ask them; their replies land here.
export function Room({ group, bots: allBots, messages, onOpenBot, onEdit }) {
  const bots = group.everyone ? allBots : allBots.filter((b) => group.members.includes(b.id));
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState('');
  const [pick, setPick] = useState(0);
  const input = useRef(null);
  const end = useRef(null);
  const caretTo = useRef(null);
  // Put the caret after an inserted @mention in the same commit, before any further typing lands.
  useLayoutEffect(() => {
    if (caretTo.current == null) return;
    input.current?.setSelectionRange(caretTo.current, caretTo.current);
    caretTo.current = null;
  }, [text]);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [messages.length]);

  // Autocomplete for the @word under the cursor.
  const caret = input.current?.selectionStart ?? text.length;
  const word = /(^|\s)@([\w-]*)$/.exec(text.slice(0, caret));
  const q = word ? word[2].toLowerCase() : null;
  const options =
    q === null
      ? []
      : [{ id: 'all', name: 'all', note: 'everyone' }, ...bots].filter((b) => b.id.startsWith(q) || handle(b).toLowerCase().startsWith(q)).slice(0, 6);
  const choose = (b) => {
    const before = text.slice(0, caret).replace(/@[\w-]*$/, `@${b.id === 'all' ? 'all' : handle(b)} `);
    setText(before + text.slice(caret));
    setPick(0);
    caretTo.current = before.length;
    input.current?.focus();
  };

  const send = async (e) => {
    e?.preventDefault();
    const t = text.trim();
    if (!t || sending) return;
    setSending(true);
    setErr('');
    try {
      await api.postGroup(group.id, t);
      setText('');
    } catch (x) {
      setErr(`Not sent: ${x.message}`);
    } finally {
      setSending(false);
      input.current?.focus();
    }
  };
  const working = bots.filter((b) => b.status === 'working' && messages.some((m) => m.mentions?.includes(b.id)));

  return (
    <div className="thread room">
      <header>
        <div className="title">
          <h2># {group.name}</h2>
          <div className="muted small group-members">
            {group.everyone ? 'Everyone on the crew' : bots.length ? bots.map((b) => b.name).join(', ') : 'No teammates yet'}
            {' · '}
            {bots.length === 1 ? `messages go to ${bots[0].name}` : '@mention who should answer'}
          </div>
        </div>
        <div className="actions">
          <button className="ghost" onClick={onEdit}>
            Edit group
          </button>
        </div>
      </header>
      <div className="chat-pane">
        <div className="messages" role="log" aria-live="polite" aria-label={group.name}>
          <div className="column">
            {messages.length === 0 && bots.length > 1 && (
              <div className="muted empty">
                Try{' '}
                <button
                  className="linkish"
                  onClick={() => {
                    setText(`@all what are you each working on?`);
                    input.current?.focus();
                  }}
                >
                  @all what are you each working on?
                </button>
              </div>
            )}
            {messages.map((m) =>
              m.role === 'system' ? (
                <div key={m.id} className="system">
                  {m.text}
                </div>
              ) : (
                <div key={m.id} className={`bubble ${m.role}`}>
                  {m.role === 'bot' && (
                    <div className="who room-who">
                      <span className="avatar tiny" style={avatarStyle(allBots.find((b) => b.id === m.botId) || { id: m.botId })} aria-hidden>
                        {initial(m.botName)}
                      </span>
                      <button className="linkish" onClick={() => onOpenBot(m.botId)}>
                        {m.botName}
                      </button>
                    </div>
                  )}
                  <div className="text">{m.role === 'bot' ? <Markdown text={m.text} /> : <Inline text={m.text} />}</div>
                </div>
              ),
            )}
            {working.map((b) => (
              <div key={b.id} className="typing" role="status">
                {b.name} is working…
              </div>
            ))}
            <div ref={end} />
          </div>
        </div>
        <form className="composer" onSubmit={send}>
          {options.length > 0 && (
            <ul className="mention-menu" role="listbox" aria-label="Mention a teammate">
              {options.map((b, i) => (
                <li
                  key={b.id}
                  role="option"
                  aria-selected={i === pick}
                  className={i === pick ? 'on' : ''}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    choose(b);
                  }}
                >
                  @{b.id === 'all' ? 'all' : handle(b)} <span className="muted small">{b.note || b.status}</span>
                </li>
              ))}
            </ul>
          )}
          <textarea
            ref={input}
            aria-label={`Message ${group.name}`}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setPick(0);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (options.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
                e.preventDefault();
                setPick((p) => (p + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length);
                return;
              }
              if (options.length && (e.key === 'Tab' || e.key === 'Enter')) {
                e.preventDefault();
                choose(options[pick] || options[0]);
                return;
              }
              if (e.key === 'Enter' && !e.shiftKey) send(e);
            }}
            placeholder={!bots.length ? 'Add teammates to this group first' : bots.length === 1 ? `Message ${bots[0].name}` : `@${handle(bots[0])} can you…`}
            rows={1}
            disabled={!bots.length}
          />
          <button className="primary" type="submit" disabled={sending || !text.trim()}>
            Send
          </button>
        </form>
        {err && (
          <div className="err composer-err" role="alert">
            {err}
          </div>
        )}
      </div>
    </div>
  );
}
