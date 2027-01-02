// ウタツヅリの E2E テストの設定。iPhone・iPad の Safari と同じ仕組み（WebKit）で、画面の大きさと指の操作をまねて試す。
// 使い方（リポジトリの直下で）: npm ci → npx playwright install webkit → npm run e2e
// Why not CI で動かす: 2027-01-02 ユーザー決定「CIは不要」。手元の Mac で動かす
import { defineConfig, devices } from '@playwright/test'

const PORT = 8123

export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.mjs',
  reporter: 'list',
  timeout: 60_000,
  use: {
    baseURL: `http://127.0.0.1:${PORT}/tatekumi-cho/`,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `node serve.mjs ${PORT}`,
    url: `http://127.0.0.1:${PORT}/tatekumi-cho/index.html`,
    reuseExistingServer: true,
  },
  projects: [
    { name: 'iPhone', use: { ...devices['iPhone 15'] } },
    { name: 'iPad', use: { ...devices['iPad (gen 11)'] } },
    { name: 'iPad横', use: { ...devices['iPad (gen 11) landscape'] } },
    { name: 'Mac Safari', use: { ...devices['Desktop Safari'] } },
  ],
})
