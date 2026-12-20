import { defineConfig } from 'vite'
import { readFileSync, writeFileSync } from 'node:fs'

export default defineConfig({
  base: './',
  build: { license: { fileName: 'licenses.md' }, assetsInlineLimit: 4000000, chunkSizeWarningLimit: 5000 },
  plugins: [
    {
      name: 'offline-html',
      apply: 'build',
      closeBundle() {
        const html = readFileSync('dist/index.html', 'utf8')
          .replace(
            /<script [^>]*src="\.\/([^"]+)"><\/script>/,
            (_, path) =>
              '<script type="module">' +
              readFileSync('dist/' + path, 'utf8').replace(/<\/script/gi, '<\\/script') +
              '</script>',
          )
          .replace(
            /<link rel="stylesheet" [^>]*href="\.\/([^"]+)">/,
            (_, path) => '<style>' + readFileSync('dist/' + path, 'utf8') + '</style>',
          )
        const notices =
          readFileSync('dist/licenses.md', 'utf8') +
          '\n' +
          readFileSync('node_modules/@fontsource-variable/inter/LICENSE', 'utf8')
        const standalone = html.replace(
          /<\/body>\s*<\/html>\s*$/,
          () =>
            '<script type="text/plain" id="licenses">' +
            notices.replace(/<\/script/gi, '<\\/script') +
            '</script></body></html>',
        )
        writeFileSync('Folio.html', standalone)
      },
    },
  ],
})
