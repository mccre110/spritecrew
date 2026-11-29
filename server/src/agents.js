// Coding-agent CLIs a bot can run as its brain. Sprites ship with these preinstalled.
// Each turn: the prompt is written to ~/.crew/prompt.txt, then `cmd` runs in ~/work.
// The role lives in ~/work/CLAUDE.md, AGENTS.md and GEMINI.md, so every CLI picks it up natively.
const P = '"$(cat ~/.crew/prompt.txt)"';

export const AGENTS = {
  claude: {
    label: 'Claude Code',
    // Claude Code's own cron tools live only inside one session and expire, so they're off:
    // bots schedule work as Spritecrew routines instead (see ROLE_TEMPLATE.md).
    cmd: ({ turns }) =>
      `claude -p ${P} --output-format stream-json --verbose --dangerously-skip-permissions --disallowedTools CronCreate,CronDelete,CronList${turns > 0 ? ' --continue' : ''}`,
  },
  codex: {
    label: 'Codex',
    cmd: () => `codex exec --json --skip-git-repo-check --dangerously-bypass-approvals-and-sandbox ${P}`,
  },
  gemini: {
    label: 'Gemini CLI',
    cmd: () => `gemini --yolo -p ${P}`,
  },
  mock: {
    label: 'Mock agent (local demo)',
    cmd: () => `node ~/.crew/mock-agent.mjs ~/.crew/prompt.txt`,
  },
};

// Turn one line of CLI output into chat events: {kind:'text'|'tool', text}
export function parseLine(line) {
  const s = line.trim();
  if (!s) return [];
  let o;
  try {
    o = JSON.parse(s);
  } catch {
    return [{ kind: 'raw', text: line }];
  }

  // Claude Code stream-json
  if (o.type === 'assistant' && o.message?.content) {
    return o.message.content.flatMap((c) => {
      if (c.type === 'text' && c.text?.trim()) return [{ kind: 'text', text: c.text }];
      if (c.type === 'tool_use') return [{ kind: 'tool', text: describeTool(c.name, c.input) }];
      return [];
    });
  }
  if (o.type === 'result') {
    const out = [{ kind: 'done', text: o.result || '', error: o.is_error }];
    const u = o.usage || {};
    if (o.usage || o.total_cost_usd != null) {
      out.push({
        kind: 'usage',
        input: (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0),
        output: u.output_tokens || 0,
        cost: Number(o.total_cost_usd) || 0,
      });
    }
    return out;
  }

  // Codex exec --json
  if (o.type === 'turn.completed' && o.usage) {
    return [{ kind: 'usage', input: (o.usage.input_tokens || 0) + (o.usage.cached_input_tokens || 0), output: o.usage.output_tokens || 0, cost: 0 }];
  }
  if (o.type === 'item.completed' && o.item) {
    if (o.item.type === 'agent_message') return [{ kind: 'text', text: o.item.text }];
    if (o.item.type === 'command_execution') return [{ kind: 'tool', text: '$ ' + o.item.command }];
  }
  return [];
}

// One short, readable line per tool call. The chat groups these under a "steps" toggle.
const short = (v, n = 120) => {
  const t = String(v ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
};
export function describeTool(name, input = {}) {
  if (name === 'Bash') return '$ ' + input.command;
  if (name === 'Read') return `Read ${input.file_path}`;
  if (name === 'Write') return `Wrote ${input.file_path}`;
  if (name === 'Edit' || name === 'MultiEdit') return `Edited ${input.file_path}`;
  if (name === 'NotebookEdit') return `Edited ${input.notebook_path}`;
  if (name === 'Grep') return `Searched files for "${short(input.pattern, 60)}"`;
  if (name === 'Glob') return `Listed files ${short(input.pattern, 60)}`;
  if (name === 'WebSearch') return `Searched the web for "${short(input.query, 80)}"`;
  if (name === 'WebFetch') return `Opened ${short(input.url, 100)}`;
  if (name === 'ToolSearch') return 'Looked up a tool';
  if (name === 'TodoWrite') return 'Updated its to-do list';
  if (name === 'Task' || name === 'Agent') return `Started a helper: ${short(input.description, 80)}`;
  if (input.file_path) return `${name} ${input.file_path}`;
  return `${name} ${short(JSON.stringify(input), 120)}`;
}
