// The UI must resync by itself after the server restarts (no manual reload).
import { test, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 8791,
  TOKEN = 'restart-token-0123456789';
const data = mkdtempSync(join(tmpdir(), 'crew-restart-'));
const start = () =>
  spawn('node', ['server/src/index.js'], {
    env: { ...process.env, CREW_MODE: 'local', CREW_DATA: data, PORT: String(PORT), CREW_AUTH_TOKEN: TOKEN },
    stdio: 'ignore',
  });
const up = async () => {
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${PORT}/api/config?token=${TOKEN}`)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('server did not start');
};

test('pending approval expires and the UI recovers after a server restart', async ({ page }) => {
  let server = start();
  try {
    await up();
    await page.goto(`http://127.0.0.1:${PORT}/?token=${TOKEN}`);
    await page.getByRole('button', { name: '+ New teammate' }).click();
    await page.getByLabel('Name').fill('Phoenix');
    await page.getByRole('button', { name: 'Create Sprite' }).click();
    await expect(page.getByText('Phoenix is ready')).toBeVisible();
    await page.getByRole('textbox', { name: 'Message Phoenix' }).fill('post to slack');
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.locator('.approval.pending')).toBeVisible();
    await expect(page.locator('.badge')).toHaveText('1');

    server.kill();
    await expect(page.getByText('Reconnecting to the server')).toBeVisible({ timeout: 10_000 });
    server = start();
    await up();

    await expect(page.locator('.approval.expired')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.approval.pending')).toHaveCount(0);
    await expect(page.locator('.badge')).toHaveCount(0);
    await expect(page.getByText('Reconnecting to the server')).toHaveCount(0);
    await expect(page.locator('.botrow', { hasText: 'Phoenix' })).toContainText('Idle');
  } finally {
    server.kill();
  }
});
