import { useState } from 'react';
import { ArrowLeftRight, ArrowRight, Box, Check, Cog, Copy, Expand, History, KeyRound, Link2, Play, ShieldCheck } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Separator } from '@/components/ui/separator';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { demo, gallery, hero, phone } from './media.js';

const REPO = 'https://github.com/mccre110/spritecrew';

function GitHubIcon(props) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" {...props}>
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

function Mark({ className }) {
  return (
    <span
      className={cn('grid size-7 place-items-center rounded-md bg-gradient-to-br from-primary to-pink-600 text-sm text-white', className)}
      aria-hidden="true"
    >
      ✦
    </span>
  );
}

function Wrap({ className, ...props }) {
  return <div className={cn('mx-auto w-full max-w-6xl px-4', className)} {...props} />;
}

function Section({ id, eyebrow, title, children, className, intro }) {
  return (
    <section id={id} className={cn('border-t py-16 md:py-20', className)}>
      <Wrap>
        {eyebrow && <p className="mb-2 text-xs font-bold tracking-[0.12em] text-brand-soft uppercase">{eyebrow}</p>}
        <h2 className="mb-3 text-3xl font-semibold tracking-tight text-balance md:text-4xl">{title}</h2>
        {intro && <p className="mb-9 max-w-2xl text-lg text-muted-foreground">{intro}</p>}
        {children}
      </Wrap>
    </section>
  );
}

function Nav() {
  return (
    <nav className="sticky top-0 z-40 border-b bg-background/85 backdrop-blur-md">
      <Wrap className="flex h-14 items-center gap-1">
        <a href="#" className="mr-auto flex items-center gap-2.5 font-bold text-foreground hover:no-underline">
          <Mark />
          Spritecrew
        </a>
        {[
          ['#sprite-native', 'Sprite-native'],
          ['#demo', 'Demo'],
          ['#tour', 'Tour'],
          ['#deploy', 'Deploy'],
        ].map(([href, label]) => (
          <Button key={href} variant="ghost" size="sm" asChild className="hidden text-muted-foreground hover:text-foreground sm:inline-flex">
            <a href={href}>{label}</a>
          </Button>
        ))}
        <Button variant="outline" size="sm" asChild className="ml-2">
          <a href={REPO}>
            <GitHubIcon />
            GitHub
          </a>
        </Button>
      </Wrap>
    </nav>
  );
}

function Hero() {
  return (
    <header className="bg-[radial-gradient(60%_50%_at_50%_0%,oklch(0.541_0.247_293/0.22),transparent_70%),radial-gradient(40%_40%_at_80%_10%,oklch(0.59_0.22_1/0.14),transparent_70%)] pt-16 pb-10 text-center md:pt-20">
      <Wrap>
        <Badge variant="outline" asChild className="mb-6 border-primary/40 bg-primary/10 px-3 py-1 text-[13px] text-brand-soft">
          <a href="https://fly.io/hacksgiving/">Built for Fly.io Hacksgiving 2026</a>
        </Badge>
        <h1 className="mx-auto mb-5 max-w-[15ch] text-[clamp(2.1rem,6vw,3.75rem)] leading-[1.08] font-bold tracking-tight text-balance">
          AI teammates that live on <span className="bg-gradient-to-r from-brand-soft to-fuchsia-300 bg-clip-text text-transparent">their own Sprite</span>
        </h1>
        <p className="mx-auto mb-8 max-w-2xl text-[clamp(1.05rem,2.2vw,1.25rem)] text-muted-foreground">
          Spritecrew is an open-source crew of always-on AI teammates. Every hire is a real Linux computer on Fly.io, running the coding agent you already pay
          for. It works in the background, keeps its files and memory, and asks before it touches the outside world.
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          <Button size="lg" asChild>
            <a href="#deploy">
              Deploy your crew
              <ArrowRight />
            </a>
          </Button>
          <Button size="lg" variant="outline" asChild>
            <a href="#demo">
              <Play />
              Watch the demo
            </a>
          </Button>
        </div>
        <Card className="mt-12 gap-0 overflow-hidden p-0 shadow-[0_30px_80px_-20px_#000c]">
          <img className="block h-auto w-full" {...hero} />
        </Card>
      </Wrap>
    </header>
  );
}

const FLOW = [
  { name: 'You', note: 'browser or phone' },
  { name: 'crew-home', note: 'server + approval queue' },
  { name: 'crew-octo, crew-herald…', note: 'one Sprite per teammate', tone: 'bot', link: 'both' },
  { name: 'crew-desk', note: 'Connectors → GitHub, Slack', tone: 'desk' },
];

const FEATURES = [
  {
    icon: Box,
    title: 'One Sprite per teammate',
    body: (
      <>
        Hiring creates a Sprite, writes the role into its agent's instructions and installs <code>sbot</code>. Each bot clones repos, runs code and keeps its
        work between messages.
      </>
    ),
  },
  {
    icon: KeyRound,
    title: 'Keyless bots',
    body: "GitHub, Slack and Kagi go through Sprites Connectors, and every Connector is locked to a separate approval desk Sprite. A bot holds no token and can't reach a Connector except through you.",
  },
  {
    icon: ShieldCheck,
    title: 'An approval desk',
    body: 'Reads run straight away. Every write shows you a card with the exact request. Approve, deny with a reason, or turn your yes into an always-allow rule.',
  },
  {
    icon: History,
    title: 'Checkpoints',
    body: "Snapshot a bot's whole machine (files, installs, memory) with Sprite checkpoints, and roll back. The current state is saved first, so a roll back can be undone.",
  },
  {
    icon: Cog,
    title: 'Services',
    body: 'The crew server, routines, live preview and an optional desktop (Xvfb, VNC, Chrome) all run as Sprite services, so they come back by themselves when a Sprite wakes.',
  },
  {
    icon: Link2,
    title: 'Private URLs',
    body: (
      <>
        Each bot serves its work on its own Sprite URL, private to your Fly org until you choose <b className="text-foreground">Make link public</b>. The
        Preview tab shows it live.
      </>
    ),
  },
];

function SpriteNative() {
  return (
    <Section
      id="sprite-native"
      eyebrow="Sprite-native"
      title="Every hire is a Sprite. Nothing else would make sense."
      intro="An agent that's always on needs a computer that's always there, wakes up when you message it, and costs nothing while it sleeps. That's a Sprite. Spritecrew is built out of Sprite primitives from top to bottom."
    >
      <ol aria-label="How a request reaches GitHub" className="mb-10 grid items-center gap-2.5 md:grid-cols-[1fr_auto_1fr_auto_1fr_auto_1fr]">
        {FLOW.map((step, i) => {
          const Arrow = step.link === 'both' ? ArrowLeftRight : ArrowRight;
          return (
            <li key={step.name} className="contents">
              {i > 0 && <Arrow aria-hidden="true" className="mx-auto size-5 rotate-90 text-muted-foreground md:rotate-0" />}
              <Card
                className={cn(
                  'gap-1 px-4 py-3.5 text-center',
                  step.tone === 'bot' && 'border-primary/40',
                  step.tone === 'desk' && 'border-warn/40 bg-[oklch(0.24_0.04_84)]',
                )}
              >
                <p className="font-semibold">{step.name}</p>
                <p className="text-[13px] text-muted-foreground">{step.note}</p>
              </Card>
            </li>
          );
        })}
      </ol>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {FEATURES.map(({ icon: Icon, title, body }) => (
          <Card key={title} className="gap-3">
            <CardHeader className="flex items-center gap-3">
              <span className="grid size-8 flex-none place-items-center rounded-md bg-primary/15 text-brand-soft">
                <Icon className="size-4" aria-hidden="true" />
              </span>
              <CardTitle className="text-base">{title}</CardTitle>
            </CardHeader>
            <CardContent>
              <CardDescription className="text-[15px] leading-relaxed">{body}</CardDescription>
            </CardContent>
          </Card>
        ))}
      </div>
    </Section>
  );
}

function Demo() {
  return (
    <Section id="demo" eyebrow="Demo" title={demo.title} intro={demo.blurb}>
      <Card className="gap-0 overflow-hidden bg-black p-0 shadow-[0_30px_80px_-30px_#000c]">
        <video className="block h-auto w-full" controls muted playsInline preload="metadata" poster={demo.poster} width={demo.width} height={demo.height}>
          <source src={demo.src} type="video/mp4" />
          <a href={demo.src}>Download the demo video</a>
        </video>
      </Card>
    </Section>
  );
}

function Shot({ shot }) {
  return (
    <Dialog>
      <Card className="gap-0 overflow-hidden p-0">
        <DialogTrigger asChild>
          <button type="button" className="group relative block cursor-zoom-in" aria-label={`Enlarge: ${shot.alt}`}>
            <img className="block h-auto w-full" src={shot.src} width={shot.width} height={shot.height} alt={shot.alt} loading="lazy" />
            <span className="absolute top-3 right-3 grid size-8 place-items-center rounded-md bg-background/80 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
              <Expand className="size-4" aria-hidden="true" />
            </span>
          </button>
        </DialogTrigger>
        <Separator />
        <p className="px-4 pt-3 pb-3.5 text-sm text-muted-foreground">
          <b className="font-semibold text-foreground">{shot.title}</b> {shot.caption}
        </p>
      </Card>
      <DialogContent className="max-h-[92vh] gap-3 overflow-auto p-3 sm:max-w-[min(92vw,1400px)]">
        <img className="block h-auto w-full rounded-md" src={shot.src} width={shot.width} height={shot.height} alt={shot.alt} />
        <DialogTitle className="px-1 text-base">{shot.title}</DialogTitle>
        <DialogDescription className="px-1 pb-1">{shot.caption}</DialogDescription>
      </DialogContent>
    </Dialog>
  );
}

function Tour() {
  return (
    <Section
      id="tour"
      eyebrow="Tour"
      title="A coworker, not a chatbot"
      intro="Bring Claude Code, Codex or Gemini CLI. Sign in once in the teammate's terminal with your own subscription and it's ready."
    >
      <div className="grid gap-5 md:grid-cols-2">
        {gallery.map((shot) => (
          <Shot key={shot.src} shot={shot} />
        ))}
      </div>
      <div className="mt-12 grid items-center gap-8 sm:grid-cols-[260px_1fr]">
        <img className="mx-auto block h-auto w-full max-w-60 rounded-[22px] border sm:max-w-none" {...phone} loading="lazy" />
        <div>
          <h3 className="mb-3 text-2xl font-semibold tracking-tight md:text-3xl">Your laptop is just a browser</h3>
          <p className="max-w-2xl text-lg text-muted-foreground">
            The whole crew runs on Fly: one home Sprite hosts the server and approval queue, and every teammate has its own Sprite. Close the lid and routines
            keep running. Approve from your phone, or from the desktop app, which notifies you when a teammate needs your OK.
          </p>
        </div>
      </div>
    </Section>
  );
}

const SETUPS = {
  sprites: {
    label: 'On Sprites',
    lines: [
      ['git clone https://github.com/mccre110/spritecrew && cd spritecrew'],
      ['npm install'],
      ['echo "SPRITES_TOKEN=<your token>" > .env', '# from sprites.dev/account, or `sprite org auth`'],
      ['npm run deploy -w server', '# add `-- --public` to open the URL beyond your Fly org'],
    ],
  },
  local: {
    label: 'Try it locally',
    lines: [
      ['git clone https://github.com/mccre110/spritecrew && cd spritecrew'],
      ['npm install'],
      ['npm run dev:mock', '# mock agent, canned GitHub and Slack replies'],
    ],
  },
};

function Terminal({ lines }) {
  const [copied, setCopied] = useState(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(lines.map(([cmd]) => cmd).join('\n'));
      setCopied('Copied');
    } catch {
      setCopied('Select to copy');
    }
    setTimeout(() => setCopied(null), 1600);
  };
  return (
    <Card className="min-w-0 gap-0 overflow-hidden bg-field p-0">
      <div className="flex items-center gap-1.5 border-b bg-card px-3.5 py-2">
        {[0, 1, 2].map((i) => (
          <i key={i} className="size-2.5 rounded-full bg-secondary" />
        ))}
        <Button variant="ghost" size="xs" onClick={copy} className="ml-auto text-muted-foreground">
          {copied === 'Copied' ? <Check /> : <Copy />}
          {copied || 'Copy'}
        </Button>
      </div>
      <pre className="overflow-x-auto p-4 text-[13.5px] leading-7">
        {lines.map(([cmd, comment]) => (
          <div key={cmd}>
            <span className="text-ok select-none">$ </span>
            {cmd}
            {comment && <span className="text-muted-foreground"> {comment}</span>}
          </div>
        ))}
      </pre>
    </Card>
  );
}

const STEPS = [
  { title: 'Hire a teammate', body: 'Pick its agent: Claude Code, Codex or Gemini CLI. Start from scratch or from the marketplace.' },
  {
    title: 'Sign it in once',
    body: (
      <>
        Open its <b className="text-foreground">Terminal</b> tab and run <code>claude</code> (or <code>codex</code>, <code>gemini</code>) to log in with your
        subscription.
      </>
    ),
  },
  {
    title: 'Add connectors',
    body: (
      <>
        From <b className="text-foreground">+ Add connector</b> in the sidebar. The approval desk Sprite is created for you, and new connectors are locked to it
        automatically.
      </>
    ),
  },
];

function Deploy() {
  return (
    <section id="deploy" className="border-t py-16 md:py-20">
      <Wrap className="grid items-start gap-10 lg:grid-cols-[1.1fr_1fr]">
        <div className="min-w-0">
          <p className="mb-2 text-xs font-bold tracking-[0.12em] text-brand-soft uppercase">Deploy it</p>
          <h2 className="mb-3 text-3xl font-semibold tracking-tight md:text-4xl">Your own crew in four commands</h2>
          <p className="mb-6 text-lg text-muted-foreground">
            You need Node 24+ and a <a href="https://sprites.dev">Sprites</a> account.
          </p>
          <Tabs defaultValue="sprites">
            <TabsList>
              {Object.entries(SETUPS).map(([key, { label }]) => (
                <TabsTrigger key={key} value={key}>
                  {label}
                </TabsTrigger>
              ))}
            </TabsList>
            <TabsContent value="sprites" className="mt-2">
              <Terminal lines={SETUPS.sprites.lines} />
              <p className="mt-5 text-sm text-muted-foreground">
                The script creates the <code>crew-home</code> Sprite, uploads and builds the app, starts it as a Sprites service and prints your link (your
                Sprite's URL plus <code>?token=…</code>). Keep it private: the token is what lets you approve your bots' actions. Re-run to update; the link
                stays the same.
              </p>
            </TabsContent>
            <TabsContent value="local" className="mt-2">
              <Terminal lines={SETUPS.local.lines} />
              <p className="mt-5 text-sm text-muted-foreground">
                No accounts needed: the whole crew runs on your machine with a mock agent. See the <a href={`${REPO}#run-it-locally`}>README</a> for Docker mode
                and the details.
              </p>
            </TabsContent>
          </Tabs>
        </div>
        <div>
          <p className="mb-4 text-xs font-bold tracking-[0.12em] text-brand-soft uppercase">Then, in the app</p>
          <ol className="grid gap-3">
            {STEPS.map((step, i) => (
              <Card key={step.title} className="flex-row items-start gap-4 px-5 py-4">
                <span className="grid size-8 flex-none place-items-center rounded-full bg-primary text-sm font-bold text-primary-foreground">{i + 1}</span>
                <div>
                  <p className="font-semibold">{step.title}</p>
                  <p className="text-[15px] text-muted-foreground">{step.body}</p>
                </div>
              </Card>
            ))}
          </ol>
        </div>
      </Wrap>
    </section>
  );
}

function Final() {
  return (
    <section className="border-t bg-[radial-gradient(50%_60%_at_50%_100%,oklch(0.541_0.247_293/0.16),transparent_70%)] py-20 text-center">
      <Wrap>
        <h2 className="mb-3 text-3xl font-semibold tracking-tight md:text-4xl">Hire your first teammate</h2>
        <p className="mx-auto mb-8 text-lg text-muted-foreground">Open source. Bring your own model. Your keys stay with you.</p>
        <div className="flex flex-wrap justify-center gap-3">
          <Button size="lg" asChild>
            <a href={REPO}>
              <GitHubIcon />
              Star on GitHub
            </a>
          </Button>
          <Button size="lg" variant="outline" asChild>
            <a href="https://fly.io/sprites/">What's a Sprite?</a>
          </Button>
        </div>
      </Wrap>
    </section>
  );
}

export default function App() {
  return (
    <>
      <Nav />
      <Hero />
      <main>
        <SpriteNative />
        <Demo />
        <Tour />
        <Deploy />
        <Final />
      </main>
      <footer className="border-t py-6 text-sm text-muted-foreground">
        <Wrap className="flex flex-wrap items-center justify-between gap-4">
          <span className="flex items-center gap-2">
            <Mark className="size-5 text-[10px]" />
            Spritecrew, built for <a href="https://fly.io/hacksgiving/">Fly.io Hacksgiving 2026</a>.
          </span>
          <span className="flex items-center gap-3">
            <a href={REPO}>GitHub</a>
            <Separator orientation="vertical" className="h-4" />
            <a href="https://docs.fly.io/sprites/concepts/connectors">Sprites Connectors</a>
          </span>
        </Wrap>
      </footer>
    </>
  );
}
