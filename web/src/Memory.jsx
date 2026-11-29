import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { when } from './time.js';
import { ConfirmButton, toast } from './Confirm.jsx';

// Memory: the bot's ~/work/MEMORY.md, which it reads every turn. Checkpoints: snapshots of its machine.
export function Memory({ bot, onRolledBack, onDirty }) {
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
    if ((idle || text === null) && text === saved) loadMemory();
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
  const cpBtn = useRef(null);
  const checkpoint = () =>
    doing('checkpoint', async () => {
      await api.checkpoint(bot.id, comment);
      setComment('');
      await loadCps();
      toast('Checkpoint saved.');
      setTimeout(() => cpBtn.current?.focus(), 0);
    });
  const rollBack = (c) =>
    doing(c.id, async () => {
      await api.restore(bot.id, c.id);
      await Promise.all([loadCps(), loadMemory()]);
      toast(`Rolled ${bot.name} back to ${c.id}. The state before it was saved as a checkpoint.`);
      onRolledBack?.();
    });
  const dirty = text !== null && text !== saved;
  // A layout effect, so the drawer knows before the next key press (an Esc right after typing).
  useLayoutEffect(() => {
    onDirty?.(dirty);
    return () => onDirty?.(false);
  }, [dirty, onDirty]);

  return (
    <div className="routines-pane">
      <div className="column">
        <section className="routine-form" aria-label="Memory">
          <h3>Memory</h3>
          <p className="muted small">{bot.name} reads this every turn and adds what it learns. Edit it to correct or teach it.</p>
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
          <p className="muted small">Snapshots {bot.name}'s files, tools and memory. Roll back if a turn goes wrong; chat isn't affected.</p>
          <div className="row-actions">
            <label className="grow">
              <span className="small">
                Note <span className="muted">(optional)</span>
              </span>
              <input value={comment} maxLength={120} onChange={(e) => setComment(e.target.value)} />
            </label>
            <button
              ref={cpBtn}
              className="ghost"
              disabled={!idle || !!busy}
              onClick={checkpoint}
              title={idle ? undefined : `Available when ${bot.name} is idle`}
            >
              {busy === 'checkpoint' ? 'Saving…' : 'Save checkpoint'}
            </button>
            {!idle && <span className="muted small">Available when {bot.name} is idle.</span>}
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
                    <ConfirmButton
                      className="ghost"
                      label={busy === c.id ? 'Rolling back…' : 'Roll back'}
                      name={`Roll back to ${c.id}`}
                      question={`Put ${bot.name}'s files back to ${when(c.created)}?`}
                      yes="Yes, roll back"
                      disabled={!idle || !!busy}
                      onConfirm={() => rollBack(c)}
                    />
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
