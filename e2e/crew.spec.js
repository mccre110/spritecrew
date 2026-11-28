import { test, expect } from '@playwright/test';

const uniq = (p) => `${p}${Date.now().toString(36).slice(-4)}`;

async function hire(page, name, role = 'Test teammate') {
  await page.goto('/');
  await page.getByRole('button', { name: '+ New teammate' }).click();
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Role').fill(role);
  await page.getByRole('button', { name: 'Create Sprite' }).click();
  await expect(page.getByRole('heading', { name })).toBeVisible();
  await expect(page.getByText(`${name} is ready`)).toBeVisible();
}

async function send(page, text) {
  await page.getByPlaceholder(/^Message /).fill(text);
  await page.getByRole('button', { name: 'Send' }).click();
}

test('hire a teammate and chat with it', async ({ page }) => {
  const name = uniq('Ada');
  await hire(page, name);
  await expect(page.locator('.sidebar')).toContainText(name);
  await send(page, 'hello there');
  await expect(page.locator('.bubble.user').last()).toHaveText('hello there');
  await expect(page.locator('.bubble.bot').last()).toContainText('I got: "hello there"');
});

test('write actions wait for approval, then run', async ({ page }) => {
  const name = uniq('Octo');
  await hire(page, name);
  await send(page, 'file an issue on acme/web');

  const card = page.locator('.approval.pending');
  await expect(card).toBeVisible();
  await expect(card).toContainText('Open a new issue on acme/web');
  await expect(card).toContainText('POST github/repos/acme/web/issues');
  await expect(card.locator('pre')).toContainText('"title": "Flaky test in CI"');
  await expect(page.locator('.botrow', { hasText: name })).toContainText('Needs your OK');
  // The read before it ran without asking.
  await expect(page.locator('.tool.read')).toContainText('read github /repos/acme/web/issues');

  await card.getByRole('button', { name: 'Approve' }).click();
  const done = page.locator('.approval.approved');
  await expect(done).toContainText('HTTP 201');
  await expect(done.getByRole('link')).toHaveAttribute('href', 'https://github.com/acme/web/issues/42');
  await expect(page.locator('.bubble.bot').last()).toContainText('Filed it.');
  await expect(page.locator('.botrow', { hasText: name })).toContainText('Idle');
});

test('denying tells the bot why and nothing runs', async ({ page }) => {
  await hire(page, uniq('Herald'));
  await send(page, 'post to slack');
  const card = page.locator('.approval.pending');
  await card.getByPlaceholder(/Reason/).fill('wrong channel');
  await card.getByRole('button', { name: 'Deny' }).click();
  await expect(page.locator('.approval.denied')).toContainText('Denied: wrong channel');
  await expect(page.locator('.approval.denied')).not.toContainText('HTTP');
  await expect(page.locator('.bubble.bot').last()).toContainText('DENIED by the human: wrong channel');
});

test('threads are separate per bot and survive reload', async ({ page }) => {
  const a = uniq('One'), b = uniq('Two');
  await hire(page, a);
  await send(page, 'message for one');
  await expect(page.locator('.bubble.bot').last()).toContainText('message for one');
  await hire(page, b);
  await expect(page.locator('.messages')).not.toContainText('message for one');
  await page.reload();
  await page.locator('.botrow', { hasText: a }).click();
  await expect(page.locator('.messages')).toContainText('message for one');
});

test('marketplace: add a template to the crew', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Marketplace/ }).click();
  const card = page.locator('.card', { hasText: 'Herald' });
  await expect(card).toContainText('standup');
  await expect(card.locator('.chip.ok', { hasText: 'slack_bot' })).toBeVisible();
  await card.getByRole('button', { name: 'Add to crew' }).click();
  await expect(page.getByRole('heading', { name: 'Herald' })).toBeVisible();
  await expect(page.getByText('Herald is ready')).toBeVisible();
  await page.locator('.starters button').first().click();
  await expect(page.getByPlaceholder('Message Herald')).toHaveValue(/standup/);
});

test('delete a teammate', async ({ page }) => {
  const name = uniq('Temp');
  await hire(page, name);
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Delete' }).click();
  await expect(page.locator('.sidebar')).not.toContainText(name);
});
