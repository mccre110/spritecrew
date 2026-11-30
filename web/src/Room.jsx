import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Icon } from './Icon.jsx';
import { singleKeysOn } from './SettingsDialog.jsx';
import { api } from './api.js';
import { Markdown, Inline } from './Markdown.jsx';
import { avatarStyle } from './colors.js';
import { Stamp, withDays, DayDivider } from './Chat.jsx';
import { topModal } from './Confirm.jsx';
import { cn } from '@/lib/utils';
import {
  forcedOn,
  avatar,
  bubble,
  chatPane,
  column,
  composer,
  composerErr,
  inlineLink,
  messages as messagesClass,
  systemNote,
  threadHeader,
  typing,
  who,
} from '@/lib/styles';

const handle = (b) => b.name.replace(/\s+/g, '');
const initial = (n) => (n || '?').trim()[0]?.toUpperCase() || '?';

// A group chat (the crew room is the first one). @mention members to ask them; their replies land here.
export function Room({ group, bots: allBots, messages, onOpenBot, onEdit, online = true }) {
  const bots = group.everyone ? allBots : allBots.filter((b) => group.members.includes(b.id));
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState('');
  const [pick, setPick] = useState(0);
  // Esc hides the @mention list until the text changes again.
  const [dismissed, setDismissed] = useState(false);
  // Where the caret is, kept in state so moving it (Home, arrows, a click) updates the @mention list too.
  const [caretPos, setCaretPos] = useState(null);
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
  // "/" puts you in the composer, as in a one-to-one chat.
  useEffect(() => {
    const k = (e) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || !singleKeysOn()) return;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.closest?.('[role=dialog]')) return;
      e.preventDefault();
      input.current?.focus();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);
  useEffect(() => {
    if (online) setErr('');
  }, [online]);
  useEffect(() => {
    if (matchMedia('(pointer: fine)').matches && !topModal()) input.current?.focus();
  }, []);

  // Autocomplete for the @word under the cursor.
  const caret = Math.min(caretPos ?? text.length, text.length);
  const word = /(^|\s)@([\w-]*)$/.exec(text.slice(0, caret));
  const q = word ? word[2].toLowerCase() : null;
  const options =
    q === null || dismissed
      ? []
      : [{ id: 'all', name: 'all', note: 'everyone' }, ...bots].filter((b) => b.id.startsWith(q) || handle(b).toLowerCase().startsWith(q)).slice(0, 6);
  const choose = (b) => {
    const before = text.slice(0, caret).replace(/@[\w-]*$/, `@${b.id === 'all' ? 'all' : handle(b)} `);
    setText(before + text.slice(caret));
    setPick(0);
    // Picked: close the list until the person types again (the caret moves after this render).
    setDismissed(true);
    caretTo.current = before.length;
    input.current?.focus();
  };

  const send = async (e) => {
    e?.preventDefault();
    const t = text.trim();
    if (!t || sending) return;
    // With more than one member, someone has to be asked; say so before sending instead of after.
    const tags = [...t.matchAll(/@([\w-]+)/g)].map((x) => x[1].toLowerCase());
    if (bots.length > 1 && !tags.some((x) => x === 'all' || bots.some((b) => b.id === x || handle(b).toLowerCase() === x))) {
      // Mentioned someone, just not anyone in this group? Say that, rather than asking for a mention.
      setErr(
        tags.length
          ? `@${tags[0]} isn't in ${group.name}. Add an @mention of someone here, like @${handle(bots[0])} or @all, or add them in the group's settings.`
          : `Add an @mention so someone answers, like @${handle(bots[0])} or @all.`,
      );
      input.current?.focus();
      return;
    }
    if (!online) return setErr("You're offline. Your message is still here; send it when the connection is back.");
    setSending(true);
    setErr('');
    try {
      await api.postGroup(group.id, t);
      setText('');
    } catch (x) {
      setErr(x.status ? `Couldn't send that. ${x.message}` : x.message);
    } finally {
      setSending(false);
      input.current?.focus();
    }
  };
  const asked = (b) => messages.some((m) => m.mentions?.includes(b.id));
  const working = bots.filter((b) => b.status === 'working' && asked(b));
  // A teammate stuck on an approval would look silent here: say so, with a way to the card.
  const waiting = bots.filter((b) => b.status === 'waiting' && asked(b));

  return (
    <div className="thread room flex h-full min-h-0 flex-col">
      <header className={threadHeader}>
        <div className="title min-w-0 flex-1">
          <h1 className="truncate text-lg leading-tight font-semibold"># {group.name}</h1>
          <div className="group-members truncate text-sm text-muted-foreground">
            {group.everyone
              ? 'Everyone on the crew'
              : bots.length
                ? bots.map((b) => b.name).join(', ')
                : "No teammates yet. Add some in this group's settings."}
            {bots.length === 1 && ` · messages go to ${bots[0].name}`}
            {bots.length > 1 && ' · @mention who should answer'}
          </div>
        </div>
        <div className="actions">
          <Button variant="ghost" size="icon" className="gear" aria-label={`${group.name} settings`} title="Name and members" onClick={onEdit}>
            <Icon name="gear" />
          </Button>
        </div>
      </header>
      <div className={chatPane}>
        <div className={messagesClass} role="log" aria-live="polite" aria-label={group.name} tabIndex={0}>
          <div className={column}>
            {bots.length === 0 && (
              <div className="empty flex flex-col items-center gap-3 py-10 text-center">
                <p className="text-muted-foreground">
                  {group.everyone ? 'No teammates yet. Hire one and they join the Crew room.' : `${group.name} has no members yet.`}
                </p>
                {group.everyone ? (
                  <Button onClick={() => (location.hash = '#/new')}>Hire a teammate</Button>
                ) : (
                  <Button onClick={() => onEdit?.()}>Add members</Button>
                )}
              </div>
            )}
            {messages.length === 0 && bots.length > 1 && (
              <div className="empty py-6 text-center text-sm text-muted-foreground">
                Try{' '}
                <Button
                  variant="link"
                  className={cn(inlineLink, 'text-sm')}
                  onClick={() => {
                    setText(`@all what are you each working on?`);
                    input.current?.focus();
                  }}
                >
                  @all what are you each working on?
                </Button>
              </div>
            )}
            {withDays(messages).map((m) =>
              m.day ? (
                <DayDivider key={m.key} day={m.day} />
              ) : m.role === 'system' ? (
                <div key={m.id} className={systemNote}>
                  {m.text}
                </div>
              ) : (
                <div key={m.id} className={bubble({ role: m.role })}>
                  {m.role === 'bot' && (
                    <div className={cn(who, 'room-who')}>
                      <span className={avatar({ size: 'tiny' })} style={avatarStyle(allBots.find((b) => b.id === m.botId) || { id: m.botId })} aria-hidden>
                        {initial(m.botName)}
                      </span>
                      <Button variant="link" className={cn(inlineLink, 'text-xs text-inherit')} onClick={() => onOpenBot(m.botId)}>
                        {m.botName}
                      </Button>
                      {m.ts && <Stamp ts={m.ts} />}
                    </div>
                  )}
                  {m.role === 'user' && (
                    <div className={cn(who, 'you')}>
                      You
                      {m.ts && <Stamp ts={m.ts} />}
                    </div>
                  )}
                  <div className="text">{m.role === 'bot' ? <Markdown text={m.text} /> : <Inline text={m.text} />}</div>
                </div>
              ),
            )}
            {working.map((b) => (
              <div key={b.id} className={typing} role="status">
                {b.name} is working…
              </div>
            ))}
            {waiting.map((b) => (
              <div
                key={b.id}
                className="waiting-row flex flex-wrap items-center gap-2 self-start rounded-lg border border-warn/40 px-3 py-2 text-sm"
                role="status"
              >
                <span>{b.name} needs your OK before it can answer.</span>
                <Button variant="secondary" size="sm" onClick={() => onOpenBot(b.id)}>
                  Open {b.name}
                </Button>
              </div>
            ))}
            <div ref={end} />
          </div>
        </div>
        <form className={composer} onSubmit={send}>
          {options.length > 0 && (
            <ul
              className="mention-menu absolute bottom-full left-5 z-20 mb-1 min-w-56 rounded-md border bg-popover p-1 text-sm shadow-md"
              role="listbox"
              id="mention-list"
              aria-label="Mention a teammate"
            >
              {options.map((b, i) => (
                <li
                  key={b.id}
                  id={`mention-${i}`}
                  role="option"
                  aria-selected={i === pick}
                  className={cn('flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 hover:bg-accent', i === pick && cn('on bg-accent', forcedOn))}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    choose(b);
                  }}
                >
                  <span className="font-medium">@{b.id === 'all' ? 'all' : handle(b)}</span>{' '}
                  <span className="text-xs text-muted-foreground">{b.note || b.status}</span>
                </li>
              ))}
            </ul>
          )}
          <span className="sr-only" role="status">
            {options.length
              ? `${options.length} ${options.length === 1 ? 'suggestion' : 'suggestions'}. Up and down to choose, Enter or Tab to pick, Esc to close.`
              : ''}
          </span>
          <Textarea
            ref={input}
            aria-label={`Message ${group.name}`}
            role="combobox"
            aria-expanded={options.length > 0}
            aria-autocomplete="list"
            aria-controls={options.length ? 'mention-list' : undefined}
            aria-activedescendant={options.length ? `mention-${pick}` : undefined}
            aria-describedby={err ? 'room-err' : undefined}
            aria-invalid={/^Add an @mention|isn't in .*Add an @mention/.test(err) || undefined}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setCaretPos(e.target.selectionStart);
              setPick(0);
              setDismissed(false);
              if (/^Add an @mention|isn't in .*Add an @mention/.test(err)) setErr('');
            }}
            onSelect={(e) => setCaretPos(e.target.selectionStart)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (options.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
                e.preventDefault();
                setPick((p) => (p + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length);
                return;
              }
              if (options.length && e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                setDismissed(true);
                return;
              }
              if (options.length && (e.key === 'Tab' || e.key === 'Enter')) {
                e.preventDefault();
                choose(options[pick] || options[0]);
                return;
              }
              if (e.key === 'Enter' && !e.shiftKey) send(e);
            }}
            placeholder={
              !bots.length
                ? group.everyone
                  ? 'Hire a teammate first'
                  : 'Add teammates to this group first'
                : bots.length === 1
                  ? `Message ${bots[0].name}`
                  : `@${handle(bots[0])} can you…`
            }
            className="max-h-[200px] min-h-10 resize-none"
            rows={1}
            disabled={!bots.length}
          />
          <Button className="h-10" type="submit" disabled={sending || !text.trim()}>
            Send
          </Button>
        </form>
        {err && (
          <div className={composerErr} role="alert" id="room-err">
            {err}
          </div>
        )}
      </div>
    </div>
  );
}
