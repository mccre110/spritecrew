import { useState } from 'react';
import { api } from './api.js';

const connected = (config) => [...new Set((Array.isArray(config?.connectors) ? config.connectors : []).map((c) => c.provider))];

// Checkboxes for the connectors a bot may use without asking. Unticked ones still work, with an approval card.
export function PickList({ config, value, onChange, name = 'this teammate' }) {
  const all = connected(config);
  if (!all.length) return null;
  return (
    <fieldset className="picks">
      <legend>Connectors</legend>
      <span className="muted small">
        {name} can read from these without asking. Every write (posting, creating, deleting) still asks you; use <strong>Always allow</strong> on a card to
        pre-approve one kind of write. It can ask for other connectors too, and you approve each request.
      </span>
      <div className="pick-row">
        {all.map((p) => (
          <label key={p} className="toggle">
            <input type="checkbox" checked={value.includes(p)} onChange={(e) => onChange(e.target.checked ? [...value, p] : value.filter((x) => x !== p))} />
            {p}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

// Per-bot editor, shown in the Rules tab.
export function BotPicks({ bot, config }) {
  const [picks, setPicks] = useState(bot.connectors || []);
  const [err, setErr] = useState('');
  const save = (next) => {
    setPicks(next);
    api.setConnectors(bot.id, next).catch((x) => {
      setErr(x.message);
      setPicks(bot.connectors || []);
    });
  };
  return (
    <div className="routine-form">
      <PickList config={config} value={picks} onChange={save} name={bot.name} />
      {!connected(config).length && <span className="muted small">No connectors yet.</span>}
      {err && (
        <div className="err" role="alert">
          {err}
        </div>
      )}
    </div>
  );
}
