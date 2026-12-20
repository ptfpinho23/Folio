const fs = require('node:fs')
fs.mkdirSync('app', { recursive: true })
fs.copyFileSync('../Folio.html', 'app/Folio.html')
fs.copyFileSync('../network/pwa/icon-512.png', 'app/icon.png')
