import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    {
      name: 'preview-noindex',
      apply: 'build',
      transformIndexHtml(html) {
        return process.env.VERCEL_ENV === 'preview'
          ? html.replace('index,follow,max-image-preview:large', 'noindex,nofollow')
          : html
      },
    },
  ],
})
