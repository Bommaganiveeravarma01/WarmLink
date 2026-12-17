import { defineConfig } from 'vite'
export default defineConfig({
  base: './',
  build: { assetsInlineLimit: 150_000, modulePreload: false },
})
