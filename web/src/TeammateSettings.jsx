import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { Routines } from './Routines.jsx';
import { Memory } from './Memory.jsx';
import { Rules } from './Rules.jsx';
import { BotPicks } from './ConnectorPicks.jsx';
import { Swatches } from './Swatches.jsx';
import { colorOf, avatarStyle } from './colors.js';

const AGENT_LABEL = { claude: 'Claude Code', codex: 'Codex', gemini: 'Gemini CLI', mock: 'Mock agent' };
const initial = (name) => (name || '?').trim().charAt(0).toUpperCase() || '?';

export const TEAMMATE_SECTIONS = [
  ['profile', 'Profile'],
  ['access', 'Access'],
  ['routines', 'Routines'],
  ['memory', 'Memory'],
];

// One teammate's less-often-changed settings, in a drawer on the right so the chat stays in view.
export function TeammateSettings({ bot, config, tz, section, onSection, onClose, onDeleted, onRan }) {
  const dlg = useRef(null);
  useEffect(() => {
    dlg.current?.showModal();
  }, []);
  const ready = bot.status !== 'provisioning';
  const count = { routines: (bot.routines || []).filter((r) => r.enabled).length, access: (bot.rules || []).length };
  return (
    <dialog ref={dlg} className="drawer" onClose={onClose} aria-labelledby="mate-title">
      <div className="drawer-head">
        <span className="avatar" style={avatarStyle(bot)} aria-hidden>
          {initial(bot.name)}
        </span>
        <h2 id="mate-title">{bot.name} settings</h2>
        <form method="dialog">
          <button className="icon-btn close-x" aria-label="Close">
            ✕
          </button>
        </form>
      </div>
      <div className="tabs drawer-tabs" role="tablist" aria-label="Sections">
        {TEAMMATE_SECTIONS.map(([k, name]) => (
          <button
            key={k}
            role="tab"
            aria-selected={section === k}
            className={section === k ? 'on' : ''}
            disabled={k === 'memory' && !ready}
            onClick={() => onSection(k)}
          >
            {name}
            {count[k] ? ` · ${count[k]}` : ''}
          </button>
        ))}
      </div>
      <div className="drawer-body">
        {section === 'profile' && <Profile bot={bot} onDeleted={onDeleted} />}
        {section === 'access' && (
          <>
            <div className="drawer-section">
              <h3>Connectors</h3>
              <BotPicks key={bot.id} bot={bot} config={config} />
            </div>
            <div className="drawer-section">
              <h3>Always-allow rules</h3>
              <Rules bot={bot} />
            </div>
          </>
        )}
        {section === 'routines' && (
          <Routines
            bot={bot}
            tz={tz}
            onRan={() => {
              dlg.current?.close();
              onRan?.();
            }}
          />
        )}
        {section === 'memory' && <Memory bot={bot} />}
      </div>
    </dialog>
  );
}

function Profile({ bot, onDeleted }) {
  const [name, setName] = useState(bot.name);
  const [role, setRole] = useState(bot.role || '');
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const patch = async (p, done) => {
    setErr('');
    setNote('');
    try {
      await api.updateBot(bot.id, p);
      if (done) setNote(done);
    } catch (x) {
      setErr(x.message);
    }
  };
  const exportIt = async () => {
    const t = await api.exportBot(bot.id);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(t, null, 2) + '\n'], { type: 'application/json' }));
    a.download = `${bot.id}.json`;
    a.click();
  };
  const del = async () => {
    setBusy(true);
    try {
      await api.deleteBot(bot.id);
      onDeleted(bot.id);
    } catch (x) {
      setErr(x.message);
      setBusy(false);
    }
  };
  return (
    <div className="stack drawer-section">
      <form
        className="inline-edit"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim() && name.trim() !== bot.name) patch({ name }, 'Renamed.');
        }}
      >
        <label>
          Name
          <div className="row">
            <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} required />
            <button className="ghost" type="submit" disabled={!name.trim() || name.trim() === bot.name}>
              Rename
            </button>
          </div>
        </label>
      </form>
      <fieldset className="color-field">
        <legend>Color</legend>
        <div className="color-pop inline">
          <Swatches value={colorOf(bot)} onChange={(color) => patch({ color })} />
        </div>
      </fieldset>
      <label>
        Role
        <textarea rows={7} value={role} maxLength={8000} onChange={(e) => setRole(e.target.value)} />
        <div className="row">
          <button className="ghost" disabled={role === (bot.role || '')} onClick={() => patch({ role }, 'Role saved. It applies from the next message.')}>
            Save role
          </button>
        </div>
      </label>
      {note && (
        <div className="ok small" role="status">
          {note}
        </div>
      )}
      <dl className="facts">
        <dt>Agent</dt>
        <dd>{AGENT_LABEL[bot.agent] || bot.agent}</dd>
        <dt>Machine</dt>
        <dd>
          <code>{bot.spriteName?.replace(/^(local|docker):/, '') || '…'}</code>
        </dd>
        {bot.created && (
          <>
            <dt>Hired</dt>
            <dd>{new Date(bot.created).toLocaleDateString()}</dd>
          </>
        )}
      </dl>
      <div className="danger-zone">
        <button className="ghost" onClick={exportIt} title="Download as a marketplace template">
          Export template
        </button>
        {!confirmDelete ? (
          <button className="ghost danger" onClick={() => setConfirmDelete(true)}>
            Delete {bot.name}…
          </button>
        ) : (
          <>
            <span className="small">Delete {bot.name} and its machine? This can't be undone.</span>
            <button className="ghost danger" disabled={busy} onClick={del}>
              Yes, delete
            </button>
            <button className="ghost" onClick={() => setConfirmDelete(false)}>
              Keep
            </button>
          </>
        )}
      </div>
      {err && (
        <div className="err" role="alert">
          {err}
        </div>
      )}
    </div>
  );
}
