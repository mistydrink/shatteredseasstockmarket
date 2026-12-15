import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

const COMMIT = `
if (redis.call('GET', KEYS[2]) or '0') ~= ARGV[1] then return 0 end
redis.call('MSET', KEYS[1], ARGV[2], KEYS[2], ARGV[3])
return 1`

function redisStore(url, token) {
  const call = async command => {
    const res = await fetch(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(command)
    })
    const body = await res.json()
    if (!res.ok || body.error) throw new Error(body.error ?? `redis ${res.status}`)
    return body.result
  }
  return {
    async load() {
      const [state, v] = await call(['MGET', 'market:state', 'market:version'])
      return { state: state ? JSON.parse(state) : null, v: Number(v ?? 0) }
    },
    commit: async (state, v) =>
      (await call(['EVAL', COMMIT, 2, 'market:state', 'market:version', String(v), JSON.stringify(state), String(v + 1)])) === 1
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
  return {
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
  if (url && token) return redisStore(url, token)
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
