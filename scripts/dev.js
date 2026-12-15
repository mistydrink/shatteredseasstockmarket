import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHandler } from '../lib/handler.js'
import { openStore } from '../lib/store.js'

const root = fileURLToPath(new URL('../public', import.meta.url))
const port = Number(process.env.PORT ?? 3000)
const api = createHandler(openStore())
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2'
}

createServer(async (req, res) => {
  const path = new URL(req.url, 'http://local').pathname
  if (path.startsWith('/api/')) return api(req, res)
  try {
    const file = join(root, normalize(path === '/' ? '/index.html' : path))
    const data = await readFile(file)
    res.setHeader('content-type', types[extname(file)] ?? 'application/octet-stream')
    res.end(data)
  } catch {
    res.statusCode = 404
    res.end()
  }
}).listen(port, () => console.log(`http://localhost:${port}`))
