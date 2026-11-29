import { useEffect, useState } from 'react';
import { api } from './api.js';

const when = (ms) => new Date(ms).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

// Memory: the bot's ~/work/MEMORY.md, which it reads every turn. Checkpoints: snapshots of its machine.
export function Memory({ bot, onRolledBack }) {
  const [text, setText] = useState(null);
  const [saved, setSaved] = useState(null);
  const [cps, setCps] = useState(null);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const idle = bot.status === 'idle';

  const loadMemory = () =>
    api.memory(bot.id).then(
      (r) => {
        setText(r.text);
        setSaved(r.text);
      },
      (x) => setErr(x.message),
    );
  const loadCps = () =>
    api.checkpoints(bot.id).then(setCps, (x) => {
      setCps([]);
      setErr(x.message);
    });
  // Reload when the bot finishes a turn: it may have written new notes.
  useEffect(() => {
    if (idle && text === saved) loadMemory();
  }, [bot.id, idle]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    loadCps();
  }, [bot.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const doing = async (what, fn) => {
    setBusy(what);
    setErr('');
    setNote('');
    try {
      await fn();
    } catch (x) {
      setErr(x.message);
    } finally {
      setBusy('');
    }
  };
  const save = () =>
    doing('save', async () => {
      await api.saveMemory(bot.id, text);
      setSaved(text);
      setNote('Saved.');
    });
  const checkpoint = () =>
    doing('checkpoint', async () => {
      await api.checkpoint(bot.id, comment);
      setComment('');
      await loadCps();
    });
  const rollBack = (c) => {
    if (
      !confirm(
        `Roll ${bot.name} back to ${c.id}? Its files, installs and memory go back to how they were then. The current state is saved first so you can undo.`,
      )
    )
      return;
    doing(c.id, async () => {
      await api.restore(bot.id, c.id);
      await Promise.all([loadCps(), loadMemory()]);
      onRolledBack?.();
    });
  };
  const dirty = text !== null && text !== saved;

  return (
    <div className="routines-pane">
      <div className="column">
        <section className="routine-form" aria-label="Memory">
          <h3>Memory</h3>
          <p className="muted small">
            {bot.name} reads <code>~/work/MEMORY.md</code> at the start of every turn and adds what it learns. Edit it to correct or teach it something.
          </p>
          <textarea
            aria-label={`${bot.name}'s memory`}
            className="memory-text"
            rows={12}
            value={text ?? ''}
            disabled={text === null}
            maxLength={32000}
            onChange={(e) => {
              setText(e.target.value);
              setNote('');
            }}
            placeholder={text === null ? 'Loading…' : ''}
          />
          <div className="row-actions">
            <button className="primary" disabled={!dirty || busy === 'save'} onClick={save}>
              {busy === 'save' ? 'Saving…' : 'Save memory'}
            </button>
            {dirty && (
              <button className="ghost" onClick={() => setText(saved)}>
                Discard changes
              </button>
            )}
            {note && (
              <span className="muted small" role="status">
                {note}
              </span>
            )}
          </div>
        </section>

        <section className="routine-form" aria-label="Checkpoints">
          <h3>Checkpoints</h3>
          <p className="muted small">
            A checkpoint saves {bot.name}'s whole machine: files, installed tools and memory. Roll back if a turn goes wrong. The chat history isn't changed.
          </p>
          <div className="row-actions">
            <input
              aria-label="Checkpoint note"
              value={comment}
              maxLength={120}
              onChange={(e) => setComment(e.target.value)}
              placeholder="What's this point? (optional)"
            />
            <button className="primary" disabled={!idle || !!busy} onClick={checkpoint}>
              {busy === 'checkpoint' ? 'Saving…' : 'Save checkpoint'}
            </button>
          </div>
          {cps === null ? (
            <p className="muted small">Loading…</p>
          ) : cps.length === 0 ? (
            <p className="muted small">No checkpoints yet.</p>
          ) : (
            <ul className="routine-list" aria-label="Saved checkpoints">
              {cps.map((c) => (
                <li key={c.id} className="routine">
                  <div className="routine-main">
                    <strong>
                      {c.id}
                      {c.auto ? <span className="muted small"> · automatic</span> : null}
                    </strong>
                    <span className="muted small">
                      {when(c.created)}
                      {c.comment ? ` · ${c.comment}` : ''}
                    </span>
                  </div>
                  <div className="routine-actions">
                    <button className="ghost" disabled={!idle || !!busy} onClick={() => rollBack(c)}>
                      {busy === c.id ? 'Rolling back…' : 'Roll back'}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
        {err && (
          <div className="err" role="alert">
            {err}
          </div>
        )}
      </div>
    </div>
  );
}
