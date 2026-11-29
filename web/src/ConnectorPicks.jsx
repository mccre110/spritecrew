import { useState } from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import { api } from './api.js';
import { toast } from './Confirm.jsx';

const NAMES = { github: 'GitHub', kagi: 'Kagi', slack_bot: 'Slack', slack: 'Slack', openrouter: 'OpenRouter' };
const nameOf = (p) => NAMES[p] || p;

const connected = (config) => [...new Set((Array.isArray(config?.connectors) ? config.connectors : []).map((c) => c.provider))];

// Checkboxes for the connectors a bot may use without asking. Unticked ones still work, with an approval card.
export function PickList({ config, value, onChange, name = 'this teammate', legend = true }) {
  const all = connected(config);
  if (!all.length) return null;
  return (
    <fieldset className="picks flex flex-col gap-2">
      <legend className={legend ? 'mb-2 text-sm font-medium' : 'sr-only'}>Connectors</legend>
      <span className="text-sm text-muted-foreground">
        {name} can read from ticked connectors without asking. A few safe reads, like GitHub lookups and Kagi web search, run for every teammate. Writes always
        ask you first.
      </span>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        {all.map((p) => (
          <label key={p} className="flex cursor-pointer items-center gap-2 text-sm">
            <Checkbox checked={value.includes(p)} onCheckedChange={(on) => onChange(on ? [...value, p] : value.filter((x) => x !== p))} />
            {nameOf(p)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

// Per-bot editor, in the teammate's settings (Access).
export function BotPicks({ bot, config }) {
  const [picks, setPicks] = useState(bot.connectors || []);
  const [err, setErr] = useState('');
  const save = (next) => {
    setPicks(next);
    api.setConnectors(bot.id, next).then(
      () => toast('Connectors saved.'),
      (x) => {
        setErr(x.message);
        setPicks(bot.connectors || []);
      },
    );
  };
  return (
    <div className="flex flex-col gap-2">
      <PickList config={config} value={picks} onChange={save} name={bot.name} legend={false} />
      {!connected(config).length && (
        <span className="text-sm text-muted-foreground">No connectors yet. Add one from Connectors at the bottom of the sidebar.</span>
      )}
      {err && (
        <div className="err text-sm text-destructive" role="alert">
          {err}
        </div>
      )}
    </div>
  );
}
