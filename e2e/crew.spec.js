import { test, expect } from '@playwright/test';
import { TOKEN } from '../playwright.config.js';

const uniq = (p) => `${p}${Date.now().toString(36).slice(-4)}`;

test.beforeEach(async ({ page }) => {
  await page.goto(`/?token=${TOKEN}`);
  await expect(page.locator('.brand')).toBeVisible();
});

// The big + New teammate button while the crew is empty, then the + menu beside Teammates.
async function openNew(page) {
  await page.getByRole('button', { name: /New teammate/ }).click();
  const item = page.getByRole('menuitem', { name: 'Build from scratch' });
  if (await item.isVisible()) await item.click();
}

async function hire(page, name, role = 'Test teammate') {
  await openNew(page);
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Role').fill(role);
  await page.getByRole('button', { name: /^Hire/ }).click();
  await expect(page.getByRole('heading', { name })).toBeVisible();
  await expect(page.getByText(`${name} is ready`)).toBeVisible();
}

// Opens a teammate's settings drawer on a section and returns the drawer.
async function mate(page, name, section) {
  await page.getByRole('button', { name: `${name} settings` }).click();
  const d = page.getByRole('dialog', { name: `${name} settings` });
  await d.getByRole('tab', { name: new RegExp(`^${section}`) }).click();
  return d;
}

async function send(page, text) {
  await page.getByRole('textbox', { name: /^Message / }).fill(text);
  await page.getByRole('button', { name: 'Send' }).click();
}

test('first run: welcome hero with ready-made teammates', async ({ page }) => {
  // Runs first, before any bot exists.
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Hire AI teammates');
  await expect(page.locator('.card', { hasText: 'Octo' })).toBeVisible();
  await expect(page).not.toHaveURL(/token=/); // token is moved out of the address bar
});

test('without the token the app explains how to get in', async ({ page }) => {
  await page.evaluate(() => localStorage.clear());
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Open Spritecrew from your link' })).toBeVisible();
});

test('hire a teammate and chat with it', async ({ page }) => {
  const name = uniq('Ada');
  await hire(page, name);
  await expect(page.locator('.sidebar')).toContainText(name);
  await send(page, 'hello there');
  await expect(page.locator('.bubble.user .text').last()).toHaveText('hello there');
  await expect(page.locator('.bubble.bot').last()).toContainText('I got: "hello there"');
  await expect(page.getByRole('textbox', { name: /^Message / })).toHaveValue('');
});

test('write actions wait for approval, then run', async ({ page }) => {
  const name = uniq('Octo');
  await hire(page, name);
  await send(page, 'file an issue on acme/web');

  const card = page.locator('.approval.pending');
  await expect(card).toBeVisible();
  await expect(card).toHaveAttribute('aria-label', /wants to Create on GitHub/);
  await expect(card).toContainText('Needs your OK');
  await expect(card.locator('.method')).toHaveText('POST');
  await expect(card.locator('.target')).toHaveText('GitHub /repos/acme/web/issues');
  await expect(card).toContainText('Open a new issue on acme/web');
  await expect(card.locator('pre')).toContainText('"title": "Flaky test in CI"');
  await expect(page.locator('.botrow', { hasText: name }).locator('.badge')).toHaveText('1');
  // The read before it ran without asking, and the raw sbot command line is not repeated.
  await expect(page.locator('.tool.read')).toContainText('read GitHub /repos/acme/web/issues');
  await expect(page.locator('.tool', { hasText: '$ sbot' })).toHaveCount(0);

  await card.getByRole('button', { name: 'Approve' }).dblclick();
  const done = page.locator('.approval.approved');
  await expect(done).toContainText('HTTP 201');
  await expect(done.locator('pre')).toHaveCount(0); // body collapses after the decision
  await expect(done.getByRole('link')).toHaveAttribute('href', 'https://github.com/acme/web/issues/42');
  await expect(page.locator('.bubble.bot').last()).toContainText('Filed it: https://github.com/acme/web/issues/42');
  await expect(page.locator('.botrow', { hasText: name })).not.toContainText('Needs your OK');
  await expect(page.locator('.approval .err')).toHaveCount(0); // double-click did not surface an error
});

test('denying tells the bot why and nothing runs', async ({ page }) => {
  await hire(page, uniq('Herald'));
  await send(page, 'post to slack');
  const card = page.locator('.approval.pending');
  await card.getByRole('textbox', { name: /Reason if you deny/ }).fill('wrong channel');
  await card.getByRole('button', { name: 'Deny' }).click();
  await expect(page.locator('.approval.denied')).toContainText('You denied this: wrong channel');
  await expect(page.locator('.approval.denied')).not.toContainText('HTTP');
  await expect(page.locator('.bubble.bot').last()).toContainText('DENIED by the human: wrong channel');
});

test('threads are separate per bot, drafts do not leak, state survives reload', async ({ page }) => {
  const a = uniq('One'),
    b = uniq('Two');
  await hire(page, a);
  await send(page, 'message for one');
  await expect(page.locator('.bubble.bot').last()).toContainText('message for one');
  await page.getByRole('textbox', { name: /^Message / }).fill('half-typed draft');
  await hire(page, b);
  await expect(page.locator('.messages')).not.toContainText('message for one');
  await expect(page.getByRole('textbox', { name: /^Message / })).toHaveValue('');
  await page.reload();
  await page.locator('.botrow', { hasText: a }).click();
  await expect(page.locator('.messages')).toContainText('message for one');
});

test('Hire cannot be double-submitted', async ({ page }) => {
  const name = uniq('Once');
  await page.route('**/api/bots', async (route) => {
    if (route.request().method() === 'POST') await new Promise((r) => setTimeout(r, 600));
    await route.continue();
  });
  await openNew(page);
  await page.getByLabel('Name').fill(name);
  const btn = page.getByRole('button', { name: `Hire ${name}` });
  await btn.click();
  await expect(page.getByRole('button', { name: 'Hiring…' })).toBeDisabled();
  await expect(page.getByRole('heading', { name })).toBeVisible();
  await expect(page.locator('.botrow', { hasText: name })).toHaveCount(1);
});

async function market(page) {
  await page.getByRole('navigation', { name: 'Teammates' }).getByRole('button', { name: 'New teammate' }).click();
  await page.getByRole('menuitem', { name: 'Pick from the marketplace' }).click();
}

test('marketplace: add a template to the crew', async ({ page }) => {
  await market(page);
  const card = page.locator('.card', { hasText: 'Herald' });
  await expect(card).toContainText('standup');
  await expect(card.locator('.chip.ok', { hasText: 'Slack' })).toBeVisible();
  await card.getByRole('button', { name: 'Hire Herald' }).click();
  await expect(page.getByRole('heading', { name: 'Herald' })).toBeVisible();
  await expect(page.getByText('Herald is ready')).toBeVisible();
  await page.locator('.starters button').first().click();
  await expect(page.getByRole('textbox', { name: 'Message Herald' })).toHaveValue(/standup/);
  await market(page);
  await expect(page.locator('.card', { hasText: 'Herald' }).getByRole('button', { name: 'Hire another' })).toBeVisible();
});

test('marketplace: a template brings its color and desktop', async ({ page }) => {
  const teal = /13, 148, 136/;
  const bots = await (await page.request.get('/api/bots', { headers: { 'X-Crew-Token': TOKEN } })).json();
  const tealTaken = bots.some((b) => b.color === '#0d9488');
  await market(page);
  const card = page.locator('.card', { hasText: 'Pixel' });
  await expect(card.locator('.avatar')).toHaveCSS('background-image', teal);
  await expect(card.locator('.chip', { hasText: 'Desktop' })).toBeVisible();
  await card.getByRole('button', { name: 'Hire Pixel' }).click();
  await expect(page.getByRole('heading', { name: 'Pixel' })).toBeVisible();
  const avatar = page.getByRole('button', { name: "Pixel's profile" });
  if (tealTaken) await expect(avatar).not.toHaveCSS('background-image', teal);
  else await expect(avatar).toHaveCSS('background-image', teal);
  await expect(page.getByText("Pixel's desktop is ready")).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Desktop' })).toBeVisible();
  // A second copy doesn't wear the same color as the first.
  await market(page);
  await page.locator('.card', { hasText: 'Pixel' }).getByRole('button', { name: 'Hire another' }).click();
  await expect(page.getByRole('heading', { name: 'Pixel 2' })).toBeVisible();
  await expect(page.getByRole('button', { name: "Pixel 2's profile" })).not.toHaveCSS('background-image', teal);
});

test('marketplace: add a registry in Settings, its teammates show up, remove it', async ({ page }) => {
  const { createServer } = await import('node:http');
  const srv = createServer((_req, res) =>
    res
      .writeHead(200, { 'Content-Type': 'application/json' })
      .end(JSON.stringify([{ id: 'outsider', name: 'Outsider', tagline: 'From afar', role: 'r', agent: 'claude' }])),
  );
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${srv.address().port}/crew.json`;
  try {
    await market(page);
    await expect(page.locator('.card', { hasText: 'Herald' })).toBeVisible();
    await expect(page.locator('.card', { hasText: 'Outsider' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Add a registry' }).click();
    const dlg = page.getByRole('dialog', { name: 'Settings' });
    await expect(dlg.getByRole('heading', { name: 'Marketplace' })).toBeVisible();
    const field = dlg.getByLabel('Add a registry');
    await field.fill('ftp://nope.example/x.json');
    await dlg.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(dlg.getByRole('alert')).toContainText('https');
    await field.fill(url);
    await dlg.getByRole('button', { name: 'Add', exact: true }).click();
    const row = dlg.getByRole('list', { name: 'Registries' }).getByRole('listitem').filter({ hasText: url });
    await expect(row).toContainText('1 teammate');
    await expect(field).toHaveValue('');
    await page.keyboard.press('Escape');
    await expect(page.locator('.card', { hasText: 'Outsider' })).toContainText('127.0.0.1');
    await page.getByRole('button', { name: 'Add a registry' }).click();
    await row.getByRole('button', { name: 'Remove' }).click();
    await row.getByRole('button', { name: 'Yes, remove' }).click();
    await expect(row).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.locator('.card', { hasText: 'Outsider' })).toHaveCount(0);
  } finally {
    srv.close();
  }
});

test('long names and paths do not break the layout', async ({ page }) => {
  const long = 'L' + 'o'.repeat(36) + 'ng' + Date.now().toString(36).slice(-1); // 40 chars, the max
  await hire(page, long);
  await send(page, `file an issue on acme/${'x'.repeat(300)}`);
  await expect(page.locator('.approval.pending')).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await expect(page.getByRole('button', { name: `${long} settings` })).toBeInViewport();
  await page.locator('.approval.pending').getByRole('button', { name: 'Deny' }).click();
});

test('phone layout: drawer navigation, no sideways scroll', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.locator('.sidebar')).not.toBeInViewport();
  await page.getByRole('button', { name: 'Open menu' }).click();
  await expect(page.locator('.sidebar')).toBeInViewport();
  await page.locator('.botrow').first().click();
  await expect(page.locator('.sidebar')).not.toBeInViewport();
  await expect(page.getByRole('textbox', { name: /^Message / })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test('delete a teammate selects another one', async ({ page }) => {
  const name = uniq('Temp');
  await hire(page, name);
  const d = await mate(page, name, 'Profile');
  await d.getByRole('button', { name: `Delete ${name}…` }).click();
  await d.getByRole('button', { name: 'Yes, delete' }).click();
  await expect(page.locator('.sidebar')).not.toContainText(name);
  await expect(page.locator('.thread h1')).toBeVisible();
  await expect(page.getByRole('region', { name: /^Notifications/ })).toContainText(`Deleted ${name}.`);
});

test('Kagi research runs as a read, with no approval card', async ({ page }) => {
  await hire(page, uniq('Scout'));
  await send(page, 'research fly.io sprites connectors');
  await expect(page.locator('.tool.read')).toContainText('read Kagi /search');
  await expect(page.locator('.bubble.bot').last()).toContainText("Here's what Kagi found");
  await expect(page.locator('.approval.pending')).toHaveCount(0);
});

test('terminal tab gives a live shell on the bot, and chat is still there after', async ({ page }) => {
  const name = uniq('Term');
  await hire(page, name);
  await page.getByRole('tab', { name: 'Terminal' }).click();
  await expect(page.getByText(/^Shell on /)).toBeVisible();
  await page.locator('.xterm').click();
  await page.keyboard.type('echo e2e-$((6*7))');
  await page.keyboard.press('Enter');
  await expect(page.locator('.xterm-rows')).toContainText('e2e-42');
  await page.getByRole('tab', { name: 'Chat' }).click();
  await expect(page.getByText(/^You opened a terminal on .*'s computer\.$/)).toBeVisible();
  // Flipping back keeps the same session (scrollback still there).
  await page.getByRole('tab', { name: 'Terminal' }).click();
  await expect(page.locator('.xterm-rows')).toContainText('e2e-42');
});

test('connectors: compact sub-menu, add one from it', async ({ page }) => {
  const toggle = page.getByRole('button', { name: /^Connectors/ });
  await expect(toggle).toContainText('3 connected');
  await expect(page.getByRole('dialog', { name: 'Connectors' })).toHaveCount(0); // closed by default: nothing listed in the sidebar
  await toggle.click();
  const menu = page.getByRole('dialog', { name: 'Connectors' });
  await expect(menu).toContainText('GitHub');
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await toggle.click();
  await page.getByRole('button', { name: '+ Add connector' }).click();
  const dlg = page.locator('[role="dialog"].modal');
  await expect(page.getByRole('dialog', { name: 'Add a connector' })).toBeVisible();
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('.catalog-item', { hasText: 'GitHub' })).toContainText('Connected');
  await dlg.getByRole('button', { name: /Custom API/ }).click();
  await dlg.getByLabel(/Short name/).fill('Acme');
  await dlg.getByLabel('Base URL').fill('http://not-secure.example');
  await dlg.getByLabel(/API token/).fill('secret-123456');
  await dlg.getByRole('button', { name: 'Add API' }).click();
  await expect(dlg.getByRole('alert')).toContainText('https');
  await dlg.getByLabel('Base URL').fill('https://api.acme.example');
  await dlg.getByRole('button', { name: 'Add API' }).click();
  await expect(dlg).toContainText('Acme is connected');
  await dlg.getByRole('button', { name: 'Done' }).click();
  await expect(toggle).toContainText('4 connected');
  await toggle.click();
  await expect(page.getByRole('dialog', { name: 'Connectors' })).toContainText('acme');
  await page.mouse.click(700, 300); // click away closes it
  await expect(page.getByRole('dialog', { name: 'Connectors' })).toHaveCount(0);
});

test('connector catalog: search, key-with-URL, dashboard-only and managed options', async ({ page }) => {
  await page.getByRole('button', { name: /^Connectors/ }).click();
  await page.getByRole('button', { name: '+ Add connector' }).click();
  const dlg = page.locator('[role="dialog"].modal');
  const search = dlg.getByRole('searchbox', { name: 'Search connectors' });
  await expect(search).toHaveAttribute('placeholder', /Search \d+ connectors/);
  await search.fill('redis');
  await expect(dlg.locator('.catalog-item')).toHaveCount(1);
  await dlg.getByRole('button', { name: /Upstash Redis/ }).click();
  await expect(dlg.getByLabel('REST URL')).toBeVisible();
  await dlg.getByRole('button', { name: 'All connectors' }).click();
  await search.fill('s3');
  await dlg.getByRole('button', { name: /S3-compatible/ }).click();
  await expect(dlg.getByRole('link', { name: /Sprites dashboard/ })).toHaveAttribute('href', /^https:\/\/sprites\.dev\//);
  await dlg.getByRole('button', { name: 'All connectors' }).click();
  await search.fill('openrouter');
  await dlg.getByRole('button', { name: /OpenRouter/ }).click();
  await dlg.getByRole('button', { name: /Let Fly manage it/ }).click();
  await expect(dlg).toContainText('OpenRouter is connected');
});

test('routines: schedule one, see when it runs next, run it now', async ({ page }) => {
  const name = uniq('Herald');
  await hire(page, name);
  const d = await mate(page, name, 'Routines');
  await expect(page.getByText('No routines yet.')).toBeVisible();
  const form = page.getByRole('form', { name: 'New routine' });
  await form.getByLabel(`What should ${name} do?`).fill('say good morning');
  await form.getByLabel(/^Name/).fill('Morning hello');
  await form.getByLabel('How often').selectOption('weekly');
  await form.getByLabel('Day', { exact: true }).selectOption('fri');
  await form.getByLabel(/^Time \(/).fill('08:30');
  await form.getByRole('button', { name: 'Add routine' }).click();
  const item = page.locator('.routine', { hasText: 'Morning hello' });
  await expect(item).toContainText('Every Friday at 8:30 AM');
  await expect(item).toContainText(/Next: Fri/);
  await expect(d.getByRole('tab', { name: 'Routines · 1' })).toBeVisible();

  await item.getByLabel('Morning hello enabled').click();
  await expect(item).toContainText('Paused');
  await expect(d.getByRole('tab', { name: 'Routines · 1' })).toBeVisible();

  await item.getByRole('button', { name: 'Run now' }).click();
  await expect(page.locator('.bubble.user').last()).toContainText('Routine: Morning hello');
  await expect(page.locator('.bubble.bot').last()).toContainText('I got: "say good morning"');

  await mate(page, name, 'Routines');
  const routine = page.locator('.routine', { hasText: 'Morning hello' });
  await routine.getByRole('button', { name: 'Delete' }).click();
  await expect(routine.getByRole('button', { name: 'Keep' })).toBeFocused();
  await routine.getByRole('button', { name: 'Yes, delete' }).click();
  await expect(page.getByText('No routines yet.')).toBeVisible();
});

test('memory: the bot keeps notes, you can edit them, and checkpoints roll back', async ({ page }) => {
  const name = uniq('Mimi');
  await hire(page, name);
  await send(page, 'remember the deploy branch is release');
  await expect(page.locator('.bubble.bot').last()).toContainText('Noted in MEMORY.md');

  await mate(page, name, 'Memory');
  const box = page.getByRole('textbox', { name: `${name}'s memory` });
  await expect(box).toHaveValue(/the deploy branch is release/);
  await page.getByRole('button', { name: 'Save checkpoint' }).click();
  await expect(page.getByRole('list', { name: 'Saved checkpoints' })).toContainText('v1');

  await box.fill('# Memory\n\n- the deploy branch is main\n');
  await page.getByRole('button', { name: 'Save memory' }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Saved\.$/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await send(page, 'what do you remember?');
  await expect(page.locator('.bubble.bot').last()).toContainText('the deploy branch is main');

  await mate(page, name, 'Memory');
  const v1 = page.locator('.routine', { hasText: /^v1/ });
  await v1.getByRole('button', { name: 'Roll back' }).click();
  await v1.getByRole('button', { name: 'Yes, roll back' }).click();
  await expect(box).toHaveValue(/the deploy branch is release/);
  await expect(page.getByRole('list', { name: 'Saved checkpoints' })).toContainText('Before rolling back to v1');
  await page.keyboard.press('Escape');
  await expect(page.locator('.system').last()).toContainText('Rolled');
});

test('handoff: one bot asks another, you approve, the reply comes back', async ({ page }) => {
  const patch = uniq('Patch'),
    octo = uniq('Octo');
  await hire(page, patch);
  await hire(page, octo);
  await send(page, `hand off to ${patch.toLowerCase()}: please fix the flaky login test`);
  const card = page.locator('.approval.pending');
  await expect(card).toContainText(`Hand off to ${patch}`);
  await expect(card.locator('.handoff-msg')).toHaveText('please fix the flaky login test');
  await card.getByRole('button', { name: 'Approve' }).click();
  await expect(page.locator('.approval.handoff .outcome')).toHaveText(`✓ Handed to ${patch}`);
  // The reply lands back in this thread, tagged.
  const reply = page.locator('.bubble.user', { hasText: `${patch} replied:` });
  await expect(reply).toContainText(`↩ Reply from ${patch}`);
  await expect(page.locator('.bubble.bot').last()).toContainText('Thanks. Passing it on');
  // And the teammate's own thread shows who sent the work.
  await reply.getByRole('button', { name: patch }).click();
  await expect(page.getByRole('heading', { name: patch })).toBeVisible();
  await expect(page.locator('.bubble.user').first()).toContainText(`↪ Handed off by ${octo}`);
  await expect(page.locator('.bubble.user').first()).toContainText('please fix the flaky login test');
});

test('crew room: @mention autocomplete, only mentioned bots answer, replies link to threads', async ({ page }) => {
  const a = uniq('Rory'),
    b = uniq('Sasha');
  await hire(page, a);
  await hire(page, b);
  await page.getByRole('button', { name: 'Crew room' }).click();
  await expect(page.getByRole('heading', { name: '# Crew room' })).toBeVisible();
  const box = page.getByRole('combobox', { name: 'Message Crew room' });
  await box.fill(`@${a.slice(0, 5).toLowerCase()}`);
  const menu = page.getByRole('listbox', { name: 'Mention a teammate' });
  await expect(menu.getByRole('option')).toHaveCount(1);
  await box.press('Tab');
  await expect(box).toHaveValue(`@${a} `);
  await box.pressSequentially('status please');
  await box.press('Enter');
  const log = page.getByRole('log', { name: 'Crew room' });
  await expect(log.locator('.bubble.user .text').last()).toHaveText(`@${a} status please`);
  await expect(log.locator('.bubble.bot').last()).toContainText(`group Crew room) I got: "@${a} status please"`);
  await expect(log.locator('.bubble.bot')).toHaveCount(1); // the other bot stayed quiet
  await log.locator('.bubble.bot').last().getByRole('button', { name: a }).click();
  await expect(page.getByRole('heading', { name: a })).toBeVisible();
  await expect(page.locator('.bubble.user').last()).toContainText('# From Crew room');
});

test('preview: a page the bot serves shows up live', async ({ page }) => {
  const name = uniq('Vera');
  await hire(page, name);
  await page.getByRole('tab', { name: 'Preview' }).click();
  await expect(page.getByRole('status').filter({ hasText: /port/ })).toContainText('Nothing on port');
  await page.getByRole('tab', { name: 'Chat' }).click();
  await send(page, 'serve a preview page');
  await expect(page.locator('.bubble.bot').last()).toContainText('Open the Preview tab');
  await page.getByRole('tab', { name: 'Preview' }).click();
  await expect(page.getByRole('status').filter({ hasText: /port/ })).toContainText('Serving on port');
  await expect(page.frameLocator(`iframe[title="${name}'s app"]`).getByRole('heading')).toHaveText('Hello from the mock agent');
});

test('preview port: change it in settings and Preview follows it', async ({ page }) => {
  const name = uniq('Porter');
  await hire(page, name);
  const d = await mate(page, name, 'Profile');
  const port = d.getByRole('textbox', { name: 'Preview port' });
  await port.fill('80');
  await d.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(d.getByRole('alert')).toContainText('1024 to 65535');
  await port.fill('9956');
  await d.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Preview shows port 9956.')).toBeVisible();
  await d.getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('.system').filter({ hasText: 'Preview now shows port 9956' })).toBeVisible();
  await send(page, 'serve a preview page');
  await expect(page.locator('.bubble.bot').last()).toContainText('Open the Preview tab');
  await page.getByRole('tab', { name: 'Preview' }).click();
  await expect(page.locator('.preview-bar').getByRole('status')).toContainText('Serving on port 9956');
});

test('always-allow: approve once with a rule, the next one runs on its own, remove it from Rules', async ({ page }) => {
  const name = uniq('Herald');
  await hire(page, name);
  await send(page, 'post to slack');
  const card = page.locator('.approval.pending');
  await card.getByRole('button', { name: 'Always allow…' }).click();
  const form = card.getByRole('group', { name: 'Always allow' });
  await expect(form.getByRole('checkbox', { name: /channel/ })).toBeChecked();
  await expect(form.getByRole('checkbox', { name: /text/ })).not.toBeChecked();
  await expect(form).toContainText('POST slack_bot /chat.postMessage where channel=#general');
  await form.getByRole('button', { name: 'Approve and always allow' }).click();
  await expect(page.locator('.system').filter({ hasText: 'New rule' })).toBeVisible();
  await expect(page.locator('.bubble.bot').last()).toContainText('Posted to #general');

  await send(page, 'post to slack again');
  await expect(page.locator('.rule-note').last()).toContainText('Allowed by your rule');
  await expect(page.locator('.bubble.bot').last()).toContainText('Posted to #general');
  await expect(page.locator('.approval.pending')).toHaveCount(0);

  const d = await mate(page, name, 'Access · 1');
  const rules = d.getByRole('list', { name: 'Rules' });
  await expect(rules).toContainText('Used 1 time');
  await rules.getByRole('button', { name: 'Remove' }).click();
  await rules.getByRole('button', { name: 'Yes, remove' }).click();
  await expect(d.getByText('No rules yet.')).toBeVisible();
});

test('activity: turns, cost and calls show up per teammate', async ({ page }) => {
  const name = uniq('Tally');
  await hire(page, name);
  await send(page, 'research sprites');
  await expect(page.locator('.bubble.bot').last()).toContainText('Kagi found');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Usage & cost' }).click();
  await expect(page.getByRole('heading', { name: 'Usage & cost' })).toBeVisible();
  const row = page.getByRole('table', { name: 'Activity per teammate' }).getByRole('row').filter({ hasText: name });
  await expect(row.getByRole('cell').nth(0)).toHaveText('1'); // turns
  await expect(row.getByRole('cell').nth(3)).toHaveText('$0.012');
  await expect(row.getByRole('cell').nth(4)).toHaveText('1'); // the Kagi search
  await page.getByRole('radio', { name: '7 days' }).click();
  await expect(row).toBeVisible();
  await row.getByRole('button', { name }).click();
  await expect(page.getByRole('heading', { name })).toBeVisible();
});

test('groups: create one with chosen members, only they answer, rename and delete it', async ({ page }) => {
  const a = uniq('Gale'),
    b = uniq('Hugo');
  await hire(page, a);
  await hire(page, b);
  await page.getByRole('button', { name: 'New group' }).click();
  const dlg = page.getByRole('dialog', { name: 'New group' });
  await dlg.getByLabel('Name').fill('Ops');
  await dlg.getByRole('checkbox', { name: a }).check();
  await dlg.getByRole('button', { name: 'Create group' }).click();
  await expect(page.getByRole('heading', { name: '# Ops' })).toBeVisible();
  // One member: no @mention needed.
  const box = page.getByRole('combobox', { name: 'Message Ops' });
  await box.fill('morning');
  await box.press('Enter');
  const log = page.getByRole('log', { name: 'Ops' });
  await expect(log.locator('.bubble.bot').last()).toContainText('group Ops) I got: "morning"');
  await page.getByRole('button', { name: 'Ops settings' }).click();
  const edit = page.getByRole('dialog', { name: 'Ops settings' });
  await edit.getByLabel('Name').fill('Ops crew');
  await edit.getByRole('checkbox', { name: b }).check();
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: '# Ops crew' })).toBeVisible();
  await expect(page.getByRole('log', { name: 'Ops crew' })).toContainText(`Renamed to Ops crew. Added ${b}.`);
  await page.getByRole('button', { name: 'Ops crew settings' }).click();
  await page.getByRole('button', { name: 'Delete group' }).click();
  await page.getByRole('button', { name: 'Yes, delete' }).click();
  await expect(page.getByRole('button', { name: /Ops crew/ })).toHaveCount(0);
});

test('sidebar: + on Teammates opens the form, the color is picked at hire', async ({ page }) => {
  await hire(page, uniq('Ivo'));
  await expect(page.getByRole('button', { name: '+ New teammate' })).toHaveCount(0); // only shown when the crew is empty
  await page.getByRole('navigation', { name: 'Teammates' }).getByRole('button', { name: 'New teammate' }).click();
  await page.getByRole('menuitem', { name: 'Build from scratch' }).click();
  const name = uniq('Tess');
  await page.getByLabel('Name').fill(name);
  await page.getByRole('radio', { name: 'Teal' }).click();
  await page.getByRole('button', { name: /^Hire/ }).click();
  await expect(page.getByRole('heading', { name })).toBeVisible();
  await expect(page.getByRole('button', { name: `${name}'s profile` })).toHaveCSS('background-image', /13, 148, 136/);
});

test('chat renders Markdown and folds tool calls; a direct message is framed as direct', async ({ page }) => {
  const name = uniq('Mara');
  await hire(page, name);
  const box = page.getByRole('textbox', { name: `Message ${name}` });
  await box.fill('show me some markdown');
  await box.press('Enter');
  const reply = page.locator('.bubble.bot').last();
  await expect(reply.locator('strong', { hasText: 'Scheduling:' })).toBeVisible();
  await expect(reply.locator('li')).toHaveCount(5);
  await expect(reply).not.toContainText('**');
  await expect(page.getByRole('button', { name: /2 steps/ })).toBeVisible();
  await box.fill('hello');
  await box.press('Enter');
  await expect(page.locator('.bubble.bot').last()).toContainText('(mock agent, direct) I got: "hello"');
});

test('a bot asks to add a routine; approving puts it in its Routines', async ({ page }) => {
  const name = uniq('Remy');
  await hire(page, name);
  const box = page.getByRole('textbox', { name: `Message ${name}` });
  await box.fill('check the weather every day at 09:00');
  await box.press('Enter');
  const card = page.locator('.approval.pending', { hasText: 'Add a routine' });
  await expect(card).toContainText('every day at 9:00 AM');
  await expect(card.getByRole('button', { name: 'Always allow…' })).toHaveCount(0);
  await card.getByRole('button', { name: 'Approve' }).click();
  await expect(page.locator('.bubble.bot').last()).toContainText('runs every day at 09:00');
  const d = await mate(page, name, 'Routines');
  await expect(d.getByText('check the weather', { exact: false }).first()).toBeVisible();
});

test('profile: the avatar opens it, pick a color, rename, edit the role; the sidebar resizes', async ({ page }) => {
  const name = uniq('Nico');
  await hire(page, name);
  await page.getByRole('button', { name: `${name}'s profile` }).click();
  const d = page.getByRole('dialog', { name: `${name} settings` });
  await d.getByRole('radio', { name: 'Green' }).click();
  const renamed = uniq('Nina');
  await d.getByLabel('Name').fill(renamed);
  await d.getByLabel('Role').fill('Writes release notes');
  await d.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'The new role applies from the next message' })).toBeVisible();
  await expect(page.locator('.thread header .avatar')).toHaveCSS('background-image', /22, 163, 74/);
  const d2 = page.getByRole('dialog', { name: `${renamed} settings` });
  await expect(d2).toBeVisible();
  await expect(d2.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: renamed })).toBeVisible();
  await expect(page.locator('.botrow', { hasText: renamed })).toBeVisible();
  await expect(page.locator('.system').last()).toContainText('Role updated');
  const bar = page.getByRole('separator', { name: 'Resize sidebar' });
  await bar.focus();
  await bar.press('ArrowRight');
  await expect(bar).toHaveAttribute('aria-valuenow', '300');
  // A click without a drag steps to the next width, so resizing never needs a drag.
  await bar.click();
  await expect(bar).toHaveAttribute('aria-valuenow', '360');
});

test('picked connectors: writes still ask, Always allow pre-approves one kind of write', async ({ page }) => {
  const name = uniq('Pia');
  await openNew(page);
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Role').fill('Posts updates');
  const picks = page.getByRole('group', { name: 'Connectors' });
  await picks.getByRole('checkbox', { name: 'Slack' }).check();
  await page.getByRole('button', { name: /^Hire/ }).click();
  await expect(page.getByText(`${name} is ready`)).toBeVisible();
  await send(page, 'post to slack');
  const card = page.locator('.approval.pending');
  await expect(card).toBeVisible(); // picking Slack doesn't pre-approve writes
  await card.getByRole('button', { name: 'Always allow…' }).click();
  await card.getByRole('button', { name: 'Approve and always allow' }).click();
  await expect(page.locator('.bubble.bot').last()).toContainText('Posted to #general');
  await send(page, 'post to slack again');
  await expect(page.locator('.rule-note').last()).toContainText('Allowed by your rule');
  await expect(page.locator('.approval.pending')).toHaveCount(0);

  const d = await mate(page, name, 'Access');
  const box = d.getByRole('checkbox', { name: 'Slack' });
  await expect(box).toBeChecked();
  await box.uncheck();
  await page.keyboard.press('Escape');
  await expect(page.locator('.system').last()).toContainText('no picked connectors');
});

test('version: Settings › About shows it and the changelog, a new build offers Reload', async ({ page }) => {
  const version = JSON.parse(await (await page.request.get('/api/config', { headers: { 'X-Crew-Token': TOKEN } })).text()).version;
  await page.keyboard.press('Control+,');
  const dlg = page.getByRole('dialog', { name: 'Settings' });
  await dlg.getByRole('button', { name: 'About' }).click();
  await expect(dlg).toContainText(`v${version}`);
  await expect(dlg.getByRole('region', { name: `v${version}` })).toContainText('running');
  await dlg.getByRole('button', { name: 'Close settings' }).click();
  // Pretend the server was redeployed: the next config has another commit, then the event stream reconnects.
  await page.route('**/api/config', async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, json: { ...(await r.json()), commit: 'fffffff' } });
  });
  await page.evaluate(() => window.dispatchEvent(new Event('crew:resync')));
  await expect(page.getByRole('status').filter({ hasText: 'Spritecrew was updated' })).toBeVisible();
});

test('settings: a modal over the current view; pick a time zone and it sticks', async ({ page }) => {
  const name = uniq('Zed');
  await hire(page, name);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const dlg = page.getByRole('dialog', { name: 'Settings' });
  await dlg.getByLabel('Time zone').selectOption('America/Los_Angeles');
  await expect(dlg.getByLabel('Time zone')).toHaveValue('America/Los_Angeles');
  await dlg.getByRole('button', { name: 'Agent keys' }).click();
  await expect(dlg).toContainText('Shared by every teammate');
  await page.keyboard.press('Escape');
  await expect(dlg).toHaveCount(0);
  await expect(page.getByRole('heading', { name })).toBeVisible(); // still where you were
  await send(page, 'hello');
  const prefs = await (await page.request.get('/api/prefs', { headers: { 'X-Crew-Token': TOKEN } })).json();
  expect(prefs).toEqual({ tz: 'America/Los_Angeles', tzPinned: true });
  await page.request.put('/api/prefs', { headers: { 'X-Crew-Token': TOKEN }, data: { tz: null } });
});

test('links: reload keeps your place, Back closes settings, Ctrl+K jumps to anyone', async ({ page }) => {
  const a = uniq('Lia');
  const b = uniq('Max');
  await hire(page, a);
  await hire(page, b);
  await expect(page).toHaveURL(new RegExp(`#/t/${b.toLowerCase()}$`));
  const d = await mate(page, b, 'Routines');
  await expect(page).toHaveURL(/\?mate=routines$/);
  await page.reload();
  await expect(page.getByRole('dialog', { name: `${b} settings` }).getByRole('tab', { name: /^Routines/ })).toHaveAttribute('aria-selected', 'true');
  await page.goBack();
  await expect(d).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: b })).toBeVisible();
  await page.keyboard.press('Control+k');
  const go = page.getByRole('combobox', { name: 'Go to a teammate or group' });
  await go.fill(a.slice(0, 3).toLowerCase() + a.slice(-2));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: a })).toBeVisible();
  await expect(page).toHaveTitle(new RegExp(`${a} · Spritecrew`));
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1, name: b })).toBeVisible();
  await page.getByRole('log').click();
  await page.keyboard.press('?');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
});

test('a teammate name can only be used once', async ({ page }) => {
  const name = uniq('Uno');
  await hire(page, name);
  await openNew(page);
  await page.getByLabel('Name').fill(name.toLowerCase());
  await page.getByRole('button', { name: /^Hire/ }).click();
  await expect(page.getByRole('alert')).toContainText(`You already have a teammate called ${name.toLowerCase()}`);
  await expect(page.getByLabel('Name')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByLabel('Name')).toBeFocused();
});

test('a group message with no @mention asks for one instead of going nowhere', async ({ page }) => {
  await hire(page, uniq('Ann'));
  await hire(page, uniq('Bea'));
  await page.getByRole('button', { name: /^Crew room/ }).click();
  const box = page.getByRole('combobox', { name: 'Message Crew room' });
  await box.fill('anyone there?');
  await box.press('Enter');
  await expect(page.getByRole('alert')).toContainText('Add an @mention so someone answers');
  await expect(box).toHaveValue('anyone there?');
  await expect(page.getByRole('log').locator('.bubble.user', { hasText: 'anyone there?' })).toHaveCount(0);
});

test('keyboard: F6 leaves the terminal', async ({ page }) => {
  const name = uniq('Kbd');
  await hire(page, name);
  await page.getByRole('tab', { name: 'Terminal' }).click();
  await expect(page.getByText(/^Shell on /)).toBeVisible();
  await page.locator('.xterm').click();
  await page.keyboard.press('Tab');
  await expect(page.locator('.xterm-helper-textarea')).toBeFocused();
  await page.keyboard.press('F6');
  await expect(page.getByRole('tab', { name: 'Terminal' })).toBeFocused();
  // Radix moves focus a tick after the key, so wait for each step like a person would.
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('tab', { name: 'Preview' })).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('tab', { name: 'Chat' })).toHaveAttribute('aria-selected', 'true');
});

test('deleting a teammate that is waiting for your OK leaves the app working', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const name = uniq('Wade');
  await hire(page, name);
  await send(page, 'file an issue on octocat/hello-world');
  await expect(page.locator('.approval.pending')).toBeVisible();
  const d = await mate(page, name, 'Profile');
  await d.getByRole('button', { name: `Delete ${name}…` }).click();
  // Esc answers the inline question with Keep, and the panel stays open.
  await page.keyboard.press('Escape');
  await expect(d.getByRole('button', { name: `Delete ${name}…` })).toBeFocused();
  await d.getByRole('button', { name: `Delete ${name}…` }).click();
  await d.getByRole('button', { name: 'Yes, delete' }).click();
  await expect(page.locator('.sidebar')).not.toContainText(name);
  await page.waitForTimeout(1500);
  await expect(page.locator('.brand')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a group says when a mentioned teammate is waiting for your OK', async ({ page }) => {
  const name = uniq('Gwen');
  await hire(page, name);
  await page.getByRole('button', { name: /^Crew room/ }).click();
  await page.getByRole('combobox', { name: 'Message Crew room' }).fill(`@${name} file an issue on octocat/hello-world`);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Send' }).click();
  const row = page.locator('.waiting-row', { hasText: `${name} needs your OK` });
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: `Open ${name}` }).click();
  await expect(page.locator('.approval.pending')).toBeVisible();
  await page.locator('.approval.pending').getByRole('button', { name: 'Deny' }).click();
});

test('focus never falls to the page after a control goes away, and unsaved edits are not lost on Esc', async ({ page }) => {
  const onBody = () => page.evaluate(() => document.activeElement === document.body || !document.activeElement);
  const name = uniq('Fay');
  await hire(page, name);
  await send(page, 'file an issue on octocat/hello-world');
  const card = page.locator('.approval.pending');
  await card.getByRole('button', { name: 'Always allow…' }).click();
  await expect(card.getByLabel('Rule path')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(card.getByRole('button', { name: 'Always allow…' })).toBeFocused();
  await card.getByRole('button', { name: 'Deny' }).click();
  expect(await onBody()).toBe(false);

  const d = await mate(page, name, 'Profile');
  await d.getByLabel('Role').fill('Edited but not saved');
  await page.keyboard.press('Escape');
  await expect(d.getByRole('alertdialog', { name: 'Unsaved changes' })).toBeVisible();
  await expect(d.getByRole('button', { name: 'Keep editing' })).toBeFocused();
  // A second Esc still doesn't throw the edits away.
  await page.keyboard.press('Escape');
  await expect(d).toBeVisible();
  await expect(d.getByLabel('Role')).toHaveValue('Edited but not saved');
  await d.getByRole('button', { name: 'Keep editing' }).click();
  await d.getByRole('button', { name: 'Save changes' }).click();
  await expect(d.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  expect(await onBody()).toBe(false);
  await page.keyboard.press('Escape');
  await expect(d).toHaveCount(0);
});

test('memory edits and a routine draft are guarded too; the bar goes once they are saved', async ({ page }) => {
  const name = uniq('Gus');
  await hire(page, name);
  const d = await mate(page, name, 'Memory');
  const box = d.getByRole('textbox', { name: `${name}'s memory` });
  await box.fill('# Memory\n\n- an unsaved note\n');
  await page.keyboard.press('Escape');
  await expect(d.getByRole('alertdialog', { name: 'Unsaved changes' })).toContainText('memory');
  await d.getByRole('button', { name: 'Save memory' }).click();
  await expect(d.getByRole('alertdialog', { name: 'Unsaved changes' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(d).toHaveCount(0);
});

test('phone landscape keeps the menu button', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.reload();
  await expect(page.locator('.sidebar')).not.toBeInViewport();
  await page.getByRole('button', { name: /^Open menu/ }).click();
  await expect(page.locator('.sidebar')).toBeInViewport();
});

// The pixel at the middle of the desktop canvas, in framebuffer coordinates.
const deskPixel = (page) =>
  page.locator('.desktop-host canvas').evaluate((c) => [
    ...c
      .getContext('2d')
      .getImageData(c.width / 2, c.height / 2, 1, 1)
      .data.slice(0, 3),
  ]);

test('desktop: off by default, switch it on in settings, watch, take control, F6 out, turn it off', async ({ page }) => {
  const name = uniq('Pixel');
  await hire(page, name);
  await expect(page.getByRole('tab', { name: 'Desktop' })).toHaveCount(0);
  const d = await mate(page, name, 'Profile');
  const sw = d.getByRole('switch', { name: 'Desktop' });
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  await expect(sw).toBeEnabled();
  await expect(sw).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByText(`${name}'s desktop is ready`)).toBeVisible();

  await page.getByRole('tab', { name: 'Desktop' }).click();
  await expect(page).toHaveURL(/\/desktop$/);
  await expect(page.getByRole('status').filter({ hasText: `Watching ${name}'s screen` })).toBeVisible();
  const canvas = page.locator('.desktop-host canvas');
  await expect(canvas).toBeVisible();
  await expect.poll(() => deskPixel(page)).toEqual([241, 233, 225]);
  // Watching sends no input: a click changes nothing.
  await canvas.click();
  await page.waitForTimeout(300);
  expect(await deskPixel(page)).toEqual([241, 233, 225]);
  // Take control, click, and the stand-in desktop paints a dot where you clicked.
  await page.getByRole('radio', { name: 'Take control' }).click();
  await expect(page.getByRole('status').filter({ hasText: `You're in control of ${name}'s screen` })).toContainText('Press F6');
  await canvas.click();
  await expect.poll(() => deskPixel(page)).toEqual([219, 39, 119]);
  // The screen takes the keyboard; F6 gives it back to the tabs.
  await page.keyboard.press('F6');
  await expect(page.getByRole('tab', { name: 'Desktop' })).toBeFocused();
  // Leaving hands control back.
  await expect(page.getByRole('radio', { name: 'Watch' })).toHaveAttribute('aria-checked', 'true');
  // The link keeps the tab across a reload.
  await page.reload();
  await expect(page.getByRole('tab', { name: 'Desktop' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.desktop-host canvas')).toBeVisible();
  await page.getByRole('tab', { name: 'Chat' }).click();
  await expect(page.getByText(/^You opened .*'s desktop\.$/).first()).toBeVisible();

  // Turning it off asks first, then the tab goes away.
  const d2 = await mate(page, name, 'Profile');
  const sw2 = d2.getByRole('switch', { name: 'Desktop' });
  await sw2.click();
  await expect(d2.getByRole('button', { name: 'Keep' })).toBeFocused();
  await d2.getByRole('button', { name: 'Yes, turn off' }).click();
  await expect(sw2).toHaveAttribute('aria-checked', 'false');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('tab', { name: 'Desktop' })).toHaveCount(0);
});

test('desktop: the hire form can turn it on, and it fits a phone', async ({ page }) => {
  const name = uniq('Easel');
  await openNew(page);
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Give it a desktop').check();
  await page.getByRole('button', { name: /^Hire/ }).click();
  await expect(page.getByText(`${name}'s desktop is ready`)).toBeVisible();
  await page.getByRole('tab', { name: 'Desktop' }).click();
  await expect(page.locator('.desktop-host canvas')).toBeVisible();
  for (const [width, height] of [
    [390, 844],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(page.locator('.desktop-host canvas')).toBeVisible();
    await expect(page.getByRole('radio', { name: 'Take control' })).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
});

test('unsaved edits survive a tab switch, and Back or a shortcut asks first', async ({ page }) => {
  const name = uniq('Ivy');
  await hire(page, name);
  const d = await mate(page, name, 'Profile');
  await d.getByLabel('Role').fill('Half-written role');
  await d.getByRole('tab', { name: /^Routines/ }).click();
  // Only the selected section shows; the others are kept but hidden.
  await expect(d.getByLabel('Role')).toBeHidden();
  await expect(d.getByRole('form', { name: 'New routine' })).toBeVisible();
  await d.getByRole('tab', { name: /^Profile/ }).click();
  await expect(d.getByRole('form', { name: 'New routine' })).toBeHidden();
  await expect(d.getByLabel('Role')).toHaveValue('Half-written role');
  // Shortcuts don't jump out from under the drawer.
  await page.keyboard.press('Control+,');
  await expect(page.getByRole('dialog', { name: 'Settings', exact: true })).toHaveCount(0);
  // Back asks instead of closing.
  await page.goBack();
  await expect(d.getByRole('alertdialog', { name: 'Unsaved changes' })).toBeVisible();
  await expect(d.getByLabel('Role')).toHaveValue('Half-written role');
  await d.getByRole('button', { name: 'Discard and close' }).click();
  await expect(d).toHaveCount(0);
});

test('a half-written message waits for you when you come back to a teammate', async ({ page }) => {
  const a = uniq('Jo');
  const b = uniq('Kim');
  await hire(page, a);
  await hire(page, b);
  await page.locator('.botrow', { hasText: a }).click();
  await page.getByRole('textbox', { name: `Message ${a}` }).fill('draft for later');
  await page.locator('.botrow', { hasText: b }).click();
  await expect(page.getByRole('textbox', { name: `Message ${b}` })).toHaveValue('');
  await page.locator('.botrow', { hasText: a }).click();
  await expect(page.getByRole('textbox', { name: `Message ${a}` })).toHaveValue('draft for later');
});

test('single-key shortcuts can be turned off in Settings', async ({ page }) => {
  // Out of the composer (it may have focus), where ? is just a character.
  const away = () => page.evaluate(() => document.activeElement?.blur());
  // The composer can take focus while the page is still settling, so try again until ? lands on the page.
  await expect(async () => {
    await away();
    await page.keyboard.press('?');
    await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible({ timeout: 1000 });
  }).toPass();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+,');
  const dlg = page.getByRole('dialog', { name: 'Settings', exact: true });
  await dlg.getByLabel(/Single-key shortcuts/).uncheck();
  await page.keyboard.press('Escape');
  await away();
  await page.keyboard.press('?');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toHaveCount(0);
  await page.evaluate(() => localStorage.removeItem('crewSingleKeys'));
});

test('Enter in the deny reason denies, but only once a reason is typed', async ({ page }) => {
  await hire(page, uniq('Herald'));
  await send(page, 'post to slack');
  const card = page.locator('.approval.pending');
  await card.getByRole('textbox', { name: /Reason if you deny/ }).press('Enter');
  await expect(card).toBeVisible();
  await card.getByRole('textbox', { name: /Reason if you deny/ }).fill('not now');
  await card.getByRole('textbox', { name: /Reason if you deny/ }).press('Enter');
  await expect(page.locator('.approval.denied')).toContainText('You denied this: not now');
});

test('Esc closes the @mention list without picking', async ({ page }) => {
  const a = uniq('Rory');
  await hire(page, a);
  await hire(page, uniq('Sasha'));
  await page
    .getByRole('button', { name: /^Crew room/ })
    .first()
    .click();
  const box = page.getByRole('combobox', { name: 'Message Crew room' });
  await box.fill(`@${a.slice(0, 3).toLowerCase()}`);
  const menu = page.getByRole('listbox', { name: 'Mention a teammate' });
  await expect(menu).toBeVisible();
  await box.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(box).toHaveValue(`@${a.slice(0, 3).toLowerCase()}`);
  await box.pressSequentially('x');
  await expect(menu).toHaveCount(0); // "@rorx" matches nobody
});

test('deleting a routine keeps focus in the list', async ({ page }) => {
  const name = uniq('Herald');
  await hire(page, name);
  await mate(page, name, 'Routines');
  const form = page.getByRole('form', { name: 'New routine' });
  for (const n of ['First', 'Second']) {
    await form.getByLabel(`What should ${name} do?`).fill(`say ${n}`);
    await form.getByLabel(/^Name/).fill(n);
    await form.getByRole('button', { name: 'Add routine' }).click();
    await expect(page.locator('.routine', { hasText: n })).toBeVisible();
  }
  await page.getByRole('button', { name: '“First”' }).click();
  await page.getByRole('button', { name: 'Yes, delete' }).click();
  await expect(page.locator('.routine', { hasText: 'First' })).toHaveCount(0);
  await expect(page.locator('.routine', { hasText: 'Second' }).locator('button:focus, input:focus')).toHaveCount(1);
});

test('reconnecting with a dialog open throws nothing, and toasts go to the dialog in front', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.keyboard.press('Control+,');
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true });
  await expect(settings).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('crew:online')));
  await settings.getByRole('button', { name: 'Show' }).click();
  const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(sheet).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('crew:toast', { detail: 'Hello from the test' })));
  await expect(sheet.locator('.toasts')).toContainText('Hello from the test');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
});

test('a profile name error sits under Name and clears as you type', async ({ page }) => {
  const name = uniq('Herald');
  await hire(page, name);
  const d = await mate(page, name, 'Profile');
  const field = d.getByLabel('Name', { exact: true });
  await field.fill('');
  await d.getByRole('button', { name: 'Save changes' }).click();
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(field).toHaveAccessibleDescription('Give your teammate a name.');
  await field.fill('X');
  await expect(d.getByText('Give your teammate a name.')).toHaveCount(0);
});

test('a new group with no members points at the members, not the name', async ({ page }) => {
  await hire(page, uniq('Rory'));
  await page.getByRole('button', { name: 'New group' }).click();
  const dlg = page.getByRole('dialog', { name: 'New group' });
  await dlg.getByLabel('Name').fill('Nobody');
  await dlg.getByRole('button', { name: 'Create group' }).click();
  await expect(dlg.getByRole('alert')).toHaveText('Pick at least one teammate.');
  await expect(dlg.getByLabel('Name')).not.toHaveAttribute('aria-describedby', 'group-err');
  await expect(dlg.getByRole('group', { name: 'Members' })).toHaveAccessibleDescription('Pick at least one teammate.');
  await expect(dlg.locator('.member-picks [role="checkbox"]').first()).toBeFocused();
  await page.keyboard.press('Escape');
});

test('after a click and F6, arrowing back onto Terminal keeps focus on the tab', async ({ page }) => {
  await hire(page, uniq('Kbd'));
  await page.getByRole('tab', { name: 'Terminal' }).click();
  await expect(page.getByText(/^Shell on /)).toBeVisible();
  await expect(page.locator('.xterm-helper-textarea')).toBeFocused();
  await page.keyboard.press('F6');
  const tab = page.getByRole('tab', { name: 'Terminal' });
  await expect(tab).toBeFocused();
  await page.keyboard.press('Home');
  await expect(page.getByRole('tab', { name: 'Chat' })).toBeFocused();
  await page.keyboard.press('End');
  await expect(tab).toBeFocused();
  await page.waitForTimeout(300);
  await expect(tab).toBeFocused();
});

test('picking an @mention closes the list, and the next Enter sends', async ({ page }) => {
  const a = uniq('Rory');
  await hire(page, a);
  await hire(page, uniq('Sasha'));
  await page
    .getByRole('button', { name: /^Crew room/ })
    .first()
    .click();
  const box = page.getByRole('combobox', { name: 'Message Crew room' });
  await box.fill(`hi @${a.slice(0, -1).toLowerCase()}`); // unique: other tests hire Rorys too
  await box.press('Enter');
  await expect(box).toHaveValue(`hi @${a} `);
  await expect(box).toHaveAttribute('aria-expanded', 'false');
  await box.press('Enter');
  await expect(page.getByRole('log', { name: 'Crew room' }).locator('.bubble.user .text').last()).toHaveText(`hi @${a}`);
});

test('moving the caret away from an @word closes the list, so Enter sends', async ({ page }) => {
  const a = uniq('Rory');
  await hire(page, a);
  await hire(page, uniq('Sasha'));
  await page
    .getByRole('button', { name: /^Crew room/ })
    .first()
    .click();
  const box = page.getByRole('combobox', { name: 'Message Crew room' });
  await box.fill(`hi @${a.slice(0, -1).toLowerCase()}`);
  await expect(box).toHaveAttribute('aria-expanded', 'true');
  await box.press('Home');
  await expect(box).toHaveAttribute('aria-expanded', 'false');
  await box.press('End');
  await expect(box).toHaveAttribute('aria-expanded', 'true');
});

test('a sticky toast stays until dismissed', async ({ page }) => {
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('crew:toast', { detail: { text: 'Needs Linear', sticky: true } })));
  const t = page.locator('.toast.sticky', { hasText: 'Needs Linear' });
  await expect(t).toBeVisible();
  await page.waitForTimeout(4500);
  await expect(t).toBeVisible();
  await t.getByRole('button', { name: 'Dismiss' }).click();
  await expect(t).toHaveCount(0);
});

test('a routine schedule error points at the hours field', async ({ page }) => {
  const name = uniq('Herald');
  await hire(page, name);
  await mate(page, name, 'Routines');
  const form = page.getByRole('form', { name: 'New routine' });
  await form.getByLabel(`What should ${name} do?`).fill('say hi');
  await form.getByLabel('How often').selectOption('hourly');
  const hours = form.getByLabel(/Every how many hours/);
  await hours.fill('');
  await form.getByRole('button', { name: 'Add routine' }).click();
  await expect(hours).toBeFocused();
  await expect(hours).toHaveAttribute('aria-invalid', 'true');
  await expect(form.getByLabel(`What should ${name} do?`)).not.toHaveAttribute('aria-invalid', 'true');
});

test('a toast never covers the focused control', async ({ page }) => {
  await hire(page, uniq('Herald'));
  await send(page, 'post to slack');
  await page.setViewportSize({ width: 667, height: 375 });
  const approve = page.locator('.approval.pending').getByRole('button', { name: 'Approve', exact: true });
  await approve.focus();
  await page.evaluate(() =>
    window.dispatchEvent(new CustomEvent('crew:toast', { detail: 'A long toast message that wraps onto a second line at this narrow width' })),
  );
  const t = page.locator('.toast').last();
  await expect(t).toBeVisible();
  const [a, b] = [await approve.boundingBox(), await t.boundingBox()];
  const hit = a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  expect(hit).toBe(false);
  await page.locator('.approval.pending').getByRole('button', { name: 'Deny' }).click();
});

test('teammate settings: a click on the page beside the drawer closes it, and asks first with unsaved edits', async ({ page }) => {
  const name = uniq('Ash');
  await hire(page, name);
  let d = await mate(page, name, 'Profile');
  await page.mouse.click(20, 300);
  await expect(d).toHaveCount(0);
  d = await mate(page, name, 'Profile');
  // A drag that starts inside the drawer and ends outside doesn't close it.
  const box = await d.boundingBox();
  await page.mouse.move(box.x + 40, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(20, 300);
  await page.mouse.up();
  await expect(d).toBeVisible();
  await d.getByLabel('Name').fill(name + 'x');
  await page.mouse.click(20, 300);
  await expect(d.getByRole('alertdialog', { name: 'Unsaved changes' })).toBeVisible();
  await expect(d).toBeVisible();
});

test('desktop setting is one compact row', async ({ page }) => {
  const name = uniq('Row');
  await hire(page, name);
  const d = await mate(page, name, 'Profile');
  const sw = d.getByRole('switch', { name: 'Desktop' });
  await expect(sw).toBeVisible();
  const swBox = await sw.boundingBox();
  const label = await d.locator('#desktop-label').boundingBox();
  // The switch sits beside the label, not under it.
  expect(Math.abs(swBox.y + swBox.height / 2 - (label.y + label.height))).toBeLessThan(30);
  await expect(d.locator('#desktop-state')).toBeHidden();
});
