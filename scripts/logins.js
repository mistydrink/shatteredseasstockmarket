import { randomBytes, randomInt, scryptSync } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PLAYERS } from '../lib/roster.js'

const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789'
const part = () => Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join('')
const people = [...PLAYERS.map(({ id, name }) => ({ id, name, role: 'player' })), { id: 'admin', name: 'Admin', role: 'admin' }]

const lines = []
const accounts = people.map(person => {
  const password = [part(), part(), part()].join('-')
  const salt = randomBytes(16)
  lines.push(`${person.id.padEnd(10)}${password}`)
  return { ...person, salt: salt.toString('hex'), hash: scryptSync(password, salt, 32).toString('hex') }
})

const target = fileURLToPath(new URL('../lib/accounts.js', import.meta.url))
writeFileSync(target, `export const ACCOUNTS = ${JSON.stringify(accounts, null, 2)}\n`)
writeFileSync(process.argv[2] ?? 'logins.txt', lines.join('\n') + '\n')
