import { cva } from 'class-variance-authority';
import { cn } from '@/lib/utils';

// Tailwind recipes for the chat pieces that the 1:1 thread and the group room both draw.
// The plain class names (bubble, user, approval, pending…) stay as hooks for the tests and forced-colors rules.

// Windows High Contrast drops backgrounds, so the selected row or swatch gets an outline there.
export const forcedOn = 'forced-colors:outline-2 forced-colors:outline-solid forced-colors:outline-[CanvasText]';

export const statusColor = { working: 'text-brand-soft', waiting: 'font-semibold text-warn', error: 'text-destructive' };
export const statusClass = (s, className) => cn('status text-muted-foreground', `s-${s}`, statusColor[s], className);

export const bubble = cva('bubble max-w-[min(80%,72ch)] rounded-2xl px-4 py-2 leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere] phone:max-w-[92%]', {
  variants: {
    role: {
      // Your words: links and code inherit the bubble's colors, and its labels are a shade softer.
      user: 'user self-end rounded-br-sm bg-primary text-primary-foreground [&_.who]:text-inherit [&_.who]:opacity-90 [&_a]:text-inherit [&_a]:underline [&_code]:rounded-[4px] [&_code]:bg-black/20 [&_code]:px-1',
      bot: 'bot self-start rounded-bl-sm border bg-card',
    },
    // A handoff is input to this teammate, but another teammate wrote it, so it isn't styled as yours.
    fromMate: { true: 'from-mate self-start rounded-br-2xl rounded-bl-sm border bg-secondary text-foreground' },
  },
});

export const who = 'who mb-0.5 flex flex-wrap items-center gap-1.5 text-xs font-semibold text-brand-soft';
export const whoDot = 'who-dot size-2 rounded-full';
// A link-looking button inside a message, a card or a sentence.
export const inlineLink = 'linkish h-auto p-0 text-left font-[inherit] text-brand-soft underline underline-offset-2 whitespace-normal';
export const systemNote = 'system self-center text-center text-xs whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]';
export const typing = 'typing animate-pulse text-xs text-brand-soft';
export const toolLine = 'tool max-w-full self-start border-l-2 px-2 py-0.5 text-xs whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]';

export const avatar = cva('avatar inline-flex flex-none items-center justify-center font-bold select-none', {
  variants: {
    size: { default: 'size-9 rounded-lg text-sm', tiny: 'tiny size-5 rounded-md text-[11px]' },
    busy: { true: 'busy animate-pulse' },
  },
  defaultVariants: { size: 'default' },
});

// The count of approvals waiting, in the warn color.
export const countBadge = 'badge h-5 min-w-5 flex-none rounded-full border-0 bg-warn px-1.5 text-xs font-bold text-[oklch(0.2_0.03_84)]';

export const dot = cva('dot inline-block size-2 flex-none rounded-full', {
  variants: {
    tone: { idle: 'bg-muted-foreground', ok: 'ok bg-ok', bad: 'bad bg-destructive', warn: 'warn-dot bg-warn' },
  },
  defaultVariants: { tone: 'idle' },
});

// The chat column and what sits around it.
export const messages = 'messages flex-1 overflow-y-auto px-5 py-5 focus-visible:-outline-offset-3 phone:px-3 phone:py-4';
export const column = 'column mx-auto flex max-w-[780px] flex-col gap-2';
export const composer = 'composer relative flex items-end gap-2 border-t px-5 py-3 phone:px-3 phone:py-2';
export const composerErr = 'err composer-err px-5 pb-2 text-sm text-destructive';
export const chatPane = 'chat-pane flex min-h-0 flex-1 flex-col [&[hidden]]:hidden';
export const threadHeader = 'flex min-h-16 items-center gap-3 border-b px-5 py-2.5 phone:flex-wrap phone:pl-15';

// Approval cards: a pending one stands out in the warn color; decided ones fade to a tinted border.
export const approvalCard = cva(
  'approval flex min-w-0 flex-col gap-2 self-stretch rounded-xl border bg-card p-4 shadow-sm focus:outline-none focus-visible:outline-2 focus-visible:outline-ring',
  {
    variants: {
      state: {
        pending:
          'pending my-2 border-2 border-warn bg-linear-to-b from-[color-mix(in_oklch,var(--warn)_9%,var(--card))] to-card to-70% shadow-[0_8px_30px_color-mix(in_oklch,var(--warn)_10%,transparent)]',
        approved: 'approved border-ok/35',
        denied: 'denied border-destructive/35',
        expired: 'expired opacity-70',
        auto: 'auto',
      },
    },
  },
);
export const approvalMethod = cva('method flex-none rounded-md px-2 py-0.5 text-xs font-extrabold', {
  variants: {
    state: { pending: 'bg-warn/18 text-warn', expired: 'bg-warn/18 text-warn', approved: 'bg-ok/16 text-ok', denied: 'bg-destructive/16 text-destructive' },
  },
  defaultVariants: { state: 'pending' },
});
export const approvalButtons = 'buttons flex flex-wrap items-end gap-2';
export const quoteBlock = 'handoff-msg rounded-r-lg border-l-[3px] border-l-primary bg-field px-3 py-2 text-sm whitespace-pre-wrap [overflow-wrap:anywhere]';
export const outcome = cva('outcome flex flex-wrap items-center gap-2 text-sm', {
  variants: { ok: { true: 'good text-ok', false: 'err text-destructive' } },
});
