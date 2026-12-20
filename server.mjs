import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
const file = new URL('./Folio.html', import.meta.url)
const port = Number(process.env.PORT || 4173)
createServer((req, res) => {
  if (req.url !== '/') return res.writeHead(404).end()
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' })
  res.end(readFileSync(file))
}).listen(port, '127.0.0.1', () => console.log('Folio is ready at http://127.0.0.1:' + port))
