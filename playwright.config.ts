import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.ts',
  timeout: 120000,
  expect: { timeout: 45000 },
  workers: 1,
  use: {
    baseURL: 'http://localhost:4191',
    viewport: { width: 880, height: 540 },
    launchOptions: {
      executablePath: process.env.CHROMIUM_PATH,
      args: [
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        '--use-vulkan=swiftshader',
        '--enable-features=Vulkan',
        '--enable-unsafe-webgpu',
      ],
    },
  },
  webServer: {
    command: 'npm run preview -- --bypass-lock --port 4191 --strictPort',
    url: 'http://localhost:4191',
    reuseExistingServer: false,
  },
})
