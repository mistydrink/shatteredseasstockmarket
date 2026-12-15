import { createHmac, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { ACCOUNTS } from './accounts.js'

const derive = promisify(scrypt)
const DAYS = 30 * 864e5
const DUMMY = { salt: '00'.repeat(16), hash: '00'.repeat(32) }

const same = (a, b) => a.length === b.length && timingSafeEqual(a, b)
const sign = (text, secret) => createHmac('sha256', secret).update(text).digest('base64url')

export const find = id => ACCOUNTS.find(account => account.id === id) ?? null

export async function verify(username, password) {
  const account = find(String(username).trim().toLowerCase())
  const { salt, hash } = account ?? DUMMY
  const key = await derive(String(password).trim(), Buffer.from(salt, 'hex'), 32)
  return same(key, Buffer.from(hash, 'hex')) ? account : null
}

export function issue(id, secret, now) {
  const body = `${id}.${now + DAYS}`
  return `${body}.${sign(body, secret)}`
}

export function read(token, secret, now) {
  const [id, until, mark] = String(token ?? '').split('.')
  if (!mark || !(Number(until) > now)) return null
  return same(Buffer.from(mark), Buffer.from(sign(`${id}.${until}`, secret))) ? find(id) : null
}

export const cookie = (value, secure, age = DAYS / 1000) =>
  `seas=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure ? '; Secure' : ''}`
