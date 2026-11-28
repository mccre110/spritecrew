// Desktop smoke test: launches the real Electron app (use xvfb-run on Linux CI),
// checks the setup screen, rejects a bad link, then runs a local crew and sees the UI.
//   cd desktop && npm i && xvfb-run -a node smoke.test.mjs
import { _electron as electron } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const here = dirname(fileURLToPath(import.meta.url));
const userData = mkdtempSync(join(tmpdir(), 'crew-desktop-'));
const executablePath = createRequire(import.meta.url)('electron'); // the binary path
const app = await electron.launch({
  executablePath,
  args: [here, `--user-data-dir=${userData}`, '--no-sandbox'],
  env: { ...process.env, CREW_DATA: join(userData, 'data') },
});
try {
  const win = await app.firstWindow();
  await win.getByRole('button', { name: 'Connect to my crew' }).waitFor();
  await win.getByRole('textbox').fill('https://example.com/no-token');
  await win.getByRole('button', { name: 'Connect to my crew' }).click();
  await win.getByText("doesn't look like a Spritecrew link").waitFor();
  console.log('ok - setup screen rejects a link without a token');

  await win.getByRole('button', { name: /Run a crew on this Mac/ }).click();
  await win.getByRole('heading', { level: 1, name: /Hire AI teammates/ }).waitFor({ timeout: 20_000 });
  assert.match(win.url(), /^http:\/\/127\.0\.0\.1:8787\//);
  console.log('ok - local crew starts and the UI loads in the app window');

  const opened = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
  assert.equal(opened, 1);
  console.log('ok - single window');
} finally {
  await app.close();
}
