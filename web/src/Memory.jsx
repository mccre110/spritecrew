import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Separator } from '@/components/ui/separator';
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
    <div className="routines-pane flex flex-col gap-6">
      <section className="routine-form flex flex-col gap-3" aria-label="Memory">
        <h3 className="font-semibold">Memory</h3>
        <p className="text-sm text-muted-foreground">{bot.name} reads this every turn and adds what it learns. Edit it to correct or teach it.</p>
        <Textarea
          aria-label={`${bot.name}'s memory`}
          className="memory-text min-h-64 font-mono text-xs md:text-xs"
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
        <div className="row-actions flex flex-wrap items-center gap-2">
          <Button disabled={!dirty || busy === 'save'} onClick={save}>
            {busy === 'save' ? 'Saving…' : 'Save memory'}
          </Button>
          {dirty && (
            <Button variant="outline" onClick={() => setText(saved)}>
              Discard changes
            </Button>
          )}
          {note && (
            <span className="text-sm text-muted-foreground" role="status">
              {note}
            </span>
          )}
        </div>
      </section>
      <Separator />
      <section className="routine-form flex flex-col gap-3" aria-label="Checkpoints">
        <h3 className="font-semibold">Checkpoints</h3>
        <p className="text-sm text-muted-foreground">Snapshots {bot.name}'s files, tools and memory. Roll back if a turn goes wrong; chat isn't affected.</p>
        <div className="row-actions flex flex-wrap items-end gap-2">
          <label className="flex min-w-40 flex-1 flex-col gap-2 text-sm">
            <span className="font-medium">
              Note <span className="font-normal text-muted-foreground">(optional)</span>
            </span>
            <Input value={comment} maxLength={120} onChange={(e) => setComment(e.target.value)} />
          </label>
          <Button ref={cpBtn} variant="outline" disabled={!idle || !!busy} onClick={checkpoint} title={idle ? undefined : `Available when ${bot.name} is idle`}>
            {busy === 'checkpoint' ? 'Saving…' : 'Save checkpoint'}
          </Button>
        </div>
        {!idle && <span className="text-sm text-muted-foreground">Available when {bot.name} is idle.</span>}
        {cps === null ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : cps.length === 0 ? (
          <p className="text-sm text-muted-foreground">No checkpoints yet.</p>
        ) : (
          <ul className="routine-list flex flex-col gap-2" aria-label="Saved checkpoints">
            {cps.map((c) => (
              <li key={c.id} className="routine flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-3">
                <div className="routine-main flex min-w-0 flex-col gap-0.5">
                  <strong className="text-sm font-semibold">
                    {c.id}
                    {c.auto ? <span className="font-normal text-muted-foreground"> · automatic</span> : null}
                  </strong>
                  <span className="text-sm text-muted-foreground">
                    {when(c.created)}
                    {c.comment ? ` · ${c.comment}` : ''}
                  </span>
                </div>
                <div className="routine-actions">
                  <ConfirmButton
                    small
                    danger={false}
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
        <div className="err text-sm text-destructive" role="alert">
          {err}
        </div>
      )}
    </div>
  );
}
