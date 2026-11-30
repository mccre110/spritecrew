import { cn } from '@/lib/utils';

// A small Markdown renderer for bot replies. It builds React elements (never HTML strings),
// so a bot can't inject markup. Links are only clickable for hosts safeUrl() trusts.

const SAFE_HOSTS = /(^|\.)(github\.com|slack\.com)$/;
export function safeUrl(u) {
  try {
    const x = new URL(u);
    return x.protocol === 'https:' && SAFE_HOSTS.test(x.hostname) ? x.href : null;
  } catch {
    return null;
  }
}

// Inline: `code`, **bold**, __bold__, *italic*, _italic_, ~~strike~~, [text](url), bare https links.
const INLINE =
  /(`+)([^`]|[^`][\s\S]*?[^`])\1|\*\*([^*\n]+?)\*\*|__([^_\n]+?)__|~~([^~\n]+?)~~|(?<![\w*])\*(?!\s)([^*\n]+?)\*(?![\w*])|(?<![\w_])_(?!\s)([^_\n]+?)_(?![\w_])|\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)|(https:\/\/[^\s)<>]+[^\s)<>.,;:!?'"])/g;

export function Inline({ text }) {
  const out = [];
  let last = 0;
  let k = 0;
  const s = String(text);
  for (const m of s.matchAll(INLINE)) {
    if (m.index > last) out.push(s.slice(last, m.index));
    last = m.index + m[0].length;
    const key = k++;
    if (m[2] != null) out.push(<code key={key}>{m[2]}</code>);
    else if (m[3] != null || m[4] != null)
      out.push(
        <strong key={key}>
          <Inline text={m[3] ?? m[4]} />
        </strong>,
      );
    else if (m[5] != null)
      out.push(
        <s key={key}>
          <Inline text={m[5]} />
        </s>,
      );
    else if (m[6] != null || m[7] != null)
      out.push(
        <em key={key}>
          <Inline text={m[6] ?? m[7]} />
        </em>,
      );
    else if (m[8] != null) {
      const href = safeUrl(m[9]);
      out.push(
        href ? (
          <a key={key} href={href} target="_blank" rel="noreferrer">
            {m[8]}
          </a>
        ) : (
          <span key={key}>
            {m[8]} <span className="text-muted-foreground">({m[9]})</span>
          </span>
        ),
      );
    } else if (m[10] != null) {
      const href = safeUrl(m[10]);
      out.push(
        href ? (
          <a key={key} href={href} target="_blank" rel="noreferrer">
            {m[10]}
          </a>
        ) : (
          m[10]
        ),
      );
    }
  }
  if (last < s.length) out.push(s.slice(last));
  return out;
}

const BULLET = /^(\s*)[-*+]\s+(.*)$/;
const ORDERED = /^(\s*)(\d{1,4})[.)]\s+(.*)$/;
const FENCE = /^\s*(```|~~~)/;
const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const QUOTE = /^\s*>\s?(.*)$/;
const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const cells = (line) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => c.trim());

const cellClass = 'border px-2 py-1 text-left';
const listClass = 'flex flex-col gap-1 pl-[1.4em] [li>&]:mt-1';
// Inline code gets a chip; code inside a fenced block doesn't.
const mdClass = cn(
  'md flex flex-col gap-2 whitespace-normal',
  '[&_code]:rounded-[5px] [&_code]:border [&_code]:bg-field [&_code]:px-1 [&_code]:text-[0.9em]',
  '[&_pre_code]:border-0 [&_pre_code]:bg-transparent [&_pre_code]:p-0',
);

// Block structure: paragraphs, headings, lists (one level of nesting), quotes, code fences, tables, rules.
export function Markdown({ text }) {
  const lines = String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n');
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const fence = FENCE.exec(line);
    if (fence) {
      const body = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) body.push(lines[i++]);
      i++;
      blocks.push(
        <pre key={blocks.length} className="md-code overflow-x-auto rounded-lg border bg-field px-3 py-2 text-xs whitespace-pre">
          <code>{body.join('\n')}</code>
        </pre>,
      );
      continue;
    }
    const h = HEADING.exec(line);
    if (h) {
      const Tag = `h${Math.min(6, h[1].length + 2)}`;
      blocks.push(
        <Tag key={blocks.length} className="md-h mt-1 text-base font-bold">
          <Inline text={h[2]} />
        </Tag>,
      );
      i++;
      continue;
    }
    if (RULE.test(line)) {
      blocks.push(<hr key={blocks.length} className="border-t" />);
      i++;
      continue;
    }
    if (line.includes('|') && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1])) {
      const head = cells(line);
      const rows = [];
      i += 2;
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) rows.push(cells(lines[i++]));
      blocks.push(
        <div key={blocks.length} className="md-table overflow-x-auto">
          <table className="border-collapse text-sm">
            <thead>
              <tr>
                {head.map((c, j) => (
                  <th key={j} className={cellClass}>
                    <Inline text={c} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, n) => (
                <tr key={n}>
                  {head.map((_, j) => (
                    <td key={j} className={cellClass}>
                      <Inline text={r[j] || ''} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    if (QUOTE.test(line)) {
      const body = [];
      while (i < lines.length && QUOTE.test(lines[i])) body.push(QUOTE.exec(lines[i++])[1]);
      blocks.push(
        <blockquote key={blocks.length} className="border-l-[3px] border-input pl-2 text-muted-foreground">
          <Markdown text={body.join('\n')} />
        </blockquote>,
      );
      continue;
    }
    if (BULLET.test(line) || ORDERED.test(line)) {
      const { node, next } = list(lines, i);
      blocks.push(<div key={blocks.length}>{node}</div>);
      i = next;
      continue;
    }
    const para = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !FENCE.test(lines[i]) &&
      !HEADING.test(lines[i]) &&
      !BULLET.test(lines[i]) &&
      !ORDERED.test(lines[i]) &&
      !QUOTE.test(lines[i])
    )
      para.push(lines[i++]);
    blocks.push(
      <p key={blocks.length}>
        {para.map((l, j) => (
          <span key={j}>
            {j > 0 && <br />}
            <Inline text={l} />
          </span>
        ))}
      </p>,
    );
  }
  return <div className={mdClass}>{blocks}</div>;
}

function list(lines, start) {
  const first = BULLET.exec(lines[start]) || ORDERED.exec(lines[start]);
  const indent = first[1].length;
  const ordered = !BULLET.test(lines[start]);
  const items = [];
  let i = start;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      // A blank line ends the list unless the next line carries on with it.
      const nx = lines[i + 1] || '';
      if ((BULLET.test(nx) || ORDERED.test(nx) || /^\s{2,}\S/.test(nx)) && nx.match(/^\s*/)[0].length >= indent) {
        i++;
        continue;
      }
      break;
    }
    const m = ordered ? ORDERED.exec(line) : BULLET.exec(line);
    const lead = line.match(/^\s*/)[0].length;
    if (m && lead === indent) {
      items.push({ text: [ordered ? m[3] : m[2]], sub: null, n: ordered ? Number(m[2]) : 0 });
      i++;
      continue;
    }
    if (lead > indent && items.length) {
      if (BULLET.test(line) || ORDERED.test(line)) {
        const { node, next } = list(lines, i);
        items.at(-1).sub = node;
        i = next;
      } else {
        items.at(-1).text.push(line.trim());
        i++;
      }
      continue;
    }
    break;
  }
  const kids = items.map((it, j) => (
    <li key={j}>
      {it.text.map((t, n) => (
        <span key={n}>
          {n > 0 && <br />}
          <Inline text={t} />
        </span>
      ))}
      {it.sub}
    </li>
  ));
  const node = ordered ? (
    <ol start={items[0]?.n || 1} className={cn(listClass, 'list-decimal')}>
      {kids}
    </ol>
  ) : (
    <ul className={cn(listClass, 'list-disc')}>{kids}</ul>
  );
  return { node, next: i };
}
