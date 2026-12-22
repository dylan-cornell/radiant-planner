import { defineConfig } from 'vite'

export default defineConfig({
  base: '/radiant-planner/',
  build: {
    rollupOptions: {
      output: { manualChunks: { react: ['react', 'react-dom/client', 'react/jsx-runtime'] } },
    },
  },
})
