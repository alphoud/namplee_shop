import { defineConfig } from '@playwright/test'

try {
  process.loadEnvFile?.('.env')
} catch {
  // .env optionnel en CI
}

// Neutralise les variables proxy locales pour le trafic 127.0.0.1 (webServer, Chrome, S3 local)
delete process.env.HTTP_PROXY
delete process.env.HTTPS_PROXY
delete process.env.http_proxy
delete process.env.https_proxy
process.env.NO_PROXY = '127.0.0.1,localhost'

const PORT = 3105
const BASE_URL = `http://127.0.0.1:${PORT}`

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 90_000,
  expect: {
    timeout: 15_000,
  },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL: BASE_URL,
    viewport: { width: 393, height: 851 },
    locale: 'fr-SN',
    timezoneId: 'Africa/Dakar',
    ...(process.platform === 'win32' && !process.env.CI ? { channel: 'chrome' } : {}),
  },
  webServer: {
    command: `node ./node_modules/next/dist/bin/next start -H 127.0.0.1 -p ${PORT}`,
    port: PORT,
    timeout: 90_000,
    reuseExistingServer: false,
    env: {
      ...process.env,
      APP_BASE_URL: BASE_URL,
      NODE_ENV: 'production',
      NO_PROXY: '127.0.0.1,localhost',
    },
  },
})
