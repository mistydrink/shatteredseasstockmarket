import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../docs/', import.meta.url))
const plain = text => text.replace(/\.(js|css)\?v=\w+/g, '.$1')
const files = readdirSync(root).filter(name => /\.(js|css|html)$/.test(name))
const texts = new Map(files.map(name => [name, plain(readFileSync(root + name, 'utf8'))]))

const hash = createHash('sha256')
for (const name of files.sort()) hash.update(texts.get(name))
const v = hash.digest('hex').slice(0, 8)

for (const [name, text] of texts) {
  const next = name.endsWith('.html')
    ? text.replace(/(href|src)="([\w-]+\.(?:js|css))"/g, `$1="$2?v=${v}"`)
    : text.replace(/from '(\.\/[\w-]+\.js)'/g, `from '$1?v=${v}'`)
  writeFileSync(root + name, next)
}
