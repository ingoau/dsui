import { defineConfig } from 'vite'

export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom/client'],
          tables: ['@tanstack/react-table', '@tanstack/react-virtual'],
          primitives: [
            '@base-ui/react/dialog',
            '@base-ui/react/menu',
            '@base-ui/react/select',
            '@base-ui/react/tabs',
            '@base-ui/react/switch',
          ],
        },
      },
    },
  },
})
