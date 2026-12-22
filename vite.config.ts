import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  base: './', // relative, so the build works at any address, including GitHub Pages
  plugins: [react(), tailwindcss()],
})
