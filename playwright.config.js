import { defineConfig } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 8790;
export const TOKEN = 'e2e-token-0123456789';
const data = mkdtempSync(join(tmpdir(), 'crew-e2e-'));

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: process.env.PW_CHROME ? { executablePath: process.env.PW_CHROME } : {},
  },
  webServer: {
    command: `npm run build && node server/src/index.js`,
    url: `http://localhost:${PORT}/api/config`,
    env: { CREW_MODE: 'local', CREW_DATA: data, PORT: String(PORT), CREW_AUTH_TOKEN: TOKEN },
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
