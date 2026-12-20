import { defineConfig } from 'vite'
export default defineConfig({
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 4500,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'physics', test: /rapier3d/ },
            { name: 'renderer', test: /node_modules\/three\// },
          ],
        },
      },
    },
  },
  preview: { allowedHosts: process.env.CODEX_PREVIEW_HOST ? [process.env.CODEX_PREVIEW_HOST] : [] },
})
