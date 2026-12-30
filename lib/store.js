import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { createClient } from 'redis'

const COMMIT = `
if (redis.call('GET', KEYS[2]) or '0') ~= ARGV[1] then return 0 end
redis.call('MSET', KEYS[1], ARGV[2], KEYS[2], ARGV[3])
return 1`

const restCaller = (url, token) => async command => {
  const res = await fetch(url, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(command)
  })
  const body = await res.json()
  if (!res.ok || body.error) throw new Error(body.error ?? `redis ${res.status}`)
  return body.result
}

function socketCaller(url) {
  let opening = null
  const open = () => {
    const client = createClient({ url, socket: { connectTimeout: 5000, reconnectStrategy: false } })
    client.on('error', () => { opening = null })
    client.on('end', () => { opening = null })
    return client.connect().catch(error => {
      opening = null
      throw error
    })
  }
  return async command => {
    const client = await (opening ??= open())
    let timer
    const late = new Promise((_, reject) => {
      timer = setTimeout(() => {
        opening = null
        client.destroy()
        reject(new Error('redis timeout'))
      }, 5000)
    })
    try {
      return await Promise.race([client.sendCommand(command.map(String)), late])
    } finally {
      clearTimeout(timer)
    }
  }
}

function redisStore(call) {
  let kept = null
  return {
    putBlob: (key, value, days = 14) => call(['SET', key, value, 'EX', String(days * 86400)]),
    getBlob: key => call(['GET', key]),
    async load() {
      if (kept && (await call(['GET', 'market:version'])) === kept.v) return { state: JSON.parse(kept.text), v: Number(kept.v) }
      const [text, v] = await call(['MGET', 'market:state', 'market:version'])
      kept = text && v ? { text, v } : null
      return { state: text ? JSON.parse(text) : null, v: Number(v ?? 0) }
    },
    async commit(state, v) {
      const text = JSON.stringify(state)
      const next = String(v + 1)
      const done = (await call(['EVAL', COMMIT, 2, 'market:state', 'market:version', String(v), text, next])) === 1
      if (done) kept = { text, v: next }
      return done
    }
  }
}

export function fileStore(path) {
  let cache = null
  let queue = Promise.resolve()
  const load = async () => {
    if (!cache) {
      try {
        cache = await readFile(path, 'utf8')
      } catch (error) {
        if (error.code !== 'ENOENT') throw error
        cache = '{"state":null,"v":0}'
      }
    }
    return JSON.parse(cache)
  }
  const write = async (state, v) => {
    if ((await load()).v !== v) return false
    const next = JSON.stringify({ state, v: v + 1 })
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path + '.tmp', next)
    await rename(path + '.tmp', path)
    cache = next
    return true
  }
  const blobs = dirname(path) + '/blobs'
  return {
    async putBlob(key, value, days) {
      await mkdir(blobs, { recursive: true })
      await writeFile(`${blobs}/${key.replace(/[^\w-]/g, '_')}`, value)
    },
    async getBlob(key) {
      try {
        return await readFile(`${blobs}/${key.replace(/[^\w-]/g, '_')}`, 'utf8')
      } catch {
        return null
      }
    },
    load,
    commit(state, v) {
      const run = queue.then(() => write(state, v))
      queue = run.catch(() => {})
      return run
    }
  }
}

export function openStore(env = process.env) {
  const url = env.KV_REST_API_URL ?? env.UPSTASH_REDIS_REST_URL
  const token = env.KV_REST_API_TOKEN ?? env.UPSTASH_REDIS_REST_TOKEN
  if (url && token) return redisStore(restCaller(url, token))
  const socket = env.REDIS_URL ?? Object.entries(env).find(([key]) => key.endsWith('_REDIS_URL'))?.[1]
  if (socket) return redisStore(socketCaller(socket))
  if (env.VERCEL) return null
  return fileStore(env.DATA_FILE ?? '.data/market.json')
}

export async function transact(store, change) {
  for (let attempt = 0; attempt < 12; attempt++) {
    const { state, v } = await store.load()
    const next = change(state) ?? state
    if (await store.commit(next, v)) return { state: next, v: v + 1 }
    await new Promise(done => setTimeout(done, 15 + Math.random() * 40 * (attempt + 1)))
  }
  throw new Error('market busy')
}
