import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: 'tests/browser',
  use: { baseURL: 'http://127.0.0.1:4173' },
  webServer: {
    command: 'pnpm --dir apps/web exec vite preview --host 127.0.0.1 --port 4173 --strictPort',
    port: 4173,
    timeout: 30000,
  },
});
