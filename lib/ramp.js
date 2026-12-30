import { randomInt } from 'node:crypto'
import { MAX_PRICE, MarketError, setPrice } from './engine.js'
import { PAST } from './past.js'

export const STEP = 600
export const STEPS = 20

function rng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function bridge(n, seed) {
  const next = rng(seed)
  const walk = [0]
  for (let i = 1; i <= n; i++) {
    const g = Math.sqrt(-2 * Math.log(next() || 1e-9)) * Math.cos(2 * Math.PI * next())
    walk.push(walk[i - 1] + g)
  }
  const end = walk[n]
  const out = walk.map((w, i) => w - end * i / n)
  const peak = Math.max(1e-9, ...out.map(Math.abs))
  return out.map(w => w / peak)
}

export function path(from, to, seed, n = STEPS) {
  const noise = bridge(n, seed)
  const amp = Math.abs(to - from) * .14 + Math.max(2, Math.max(from, to) * .006)
  return noise.map((w, i) => {
    if (i === 0) return from
    if (i === n) return to
    const k = i / n
    const ease = 1 - (1 - k) ** 2.2
    return Math.min(MAX_PRICE, Math.max(0, Math.round(from + (to - from) * ease + amp * w * Math.sin(Math.PI * k))))
  })
}

export function rampPrice(state, stock, price, now) {
  const item = Object.hasOwn(state.stocks, stock) ? state.stocks[stock] : null
  if (!item) throw new MarketError('Unknown stock')
  if (!Number.isSafeInteger(price) || price < 0 || price > MAX_PRICE) throw new MarketError('Enter a valid price')
  if (price === item.price && !item.ramp) return
  item.ramp = { from: item.price, to: price, start: now, seed: randomInt(2 ** 31), at: 0 }
}

const stepsDue = (ramp, now) => Math.min(STEPS, Math.floor((now - ramp.start) / STEP))

export const due = (state, now) =>
  Object.values(state.stocks).some(item => item.ramp && stepsDue(item.ramp, now) > item.ramp.at) ||
  (state.loans ?? []).some(loan => loan.due <= now && (!loan.defaulted || (state.users[loan.borrower]?.cash ?? 0) > 0))

export function tick(state, now, collect) {
  for (const [id, item] of Object.entries(state.stocks)) {
    const ramp = item.ramp
    if (!ramp) continue
    const points = path(ramp.from, ramp.to, ramp.seed)
    const until = stepsDue(ramp, now)
    for (let i = ramp.at + 1; i <= until; i++) {
      ramp.at = i
      try {
        setPrice(state, id, points[i], ramp.start + i * STEP)
      } catch (error) {
        if (!(error instanceof MarketError)) throw error
        delete item.ramp
        break
      }
      if (item.ramp !== ramp) break
    }
    if (item.ramp === ramp && ramp.at >= STEPS) delete item.ramp
  }
  for (const loan of [...(state.loans ?? [])]) if (loan.due <= now && (!loan.defaulted || state.users[loan.borrower].cash > 0)) collect(state, loan, loan.defaulted ? now : loan.due, 'due')
}

function history(start, end, last, seed) {
  const days = Math.max(2, Math.floor((end - start) / (3 * 864e5)))
  const noise = bridge(days, seed)
  const first = Math.round(last * .62)
  return noise.map((w, i) => [Math.round(start + (end - start) * i / days), Math.max(1, Math.round(first + (last - first) * (i / days) ** 1.3 + last * .12 * w * Math.sin(Math.PI * i / days)))])
}

function repairMisty(misty) {
  const sorted = misty.hist.map(point => point[1]).sort((a, b) => a - b)
  const median = sorted[sorted.length >> 1]
  misty.hist = misty.hist.filter(point => point[1] <= median * 20)
  if (misty.ramp && misty.ramp.to > median * 20) delete misty.ramp
  const start = Date.UTC(2023, 0, 1, 12)
  const first = misty.hist[0]
  if (first[0] - start > 30 * 864e5) misty.hist = [...history(start, first[0] - 864e5, first[1], 777).slice(0, -1), ...misty.hist]
}

export function migrate(state) {
  if (state.smoothed === 2) return false
  if (state.smoothed === 1) {
    if (state.stocks.misty) repairMisty(state.stocks.misty)
    state.smoothed = 2
    return true
  }
  for (const [id, item] of Object.entries(state.stocks)) {
    const cutoff = PAST[id]?.at(-1)?.[0] ?? 0
    const hist = item.hist
    const out = [hist[0]]
    for (let i = 1; i < hist.length; i++) {
      const [t, p] = hist[i]
      const [pt, pp] = out.at(-1)
      if (t <= cutoff || p === pp || t - pt < 1500) {
        out.push(hist[i])
        continue
      }
      const next = hist[i + 1]?.[0] ?? Infinity
      const span = Math.min(STEP * STEPS, next - t - 50)
      if (span < STEP * 4) {
        out.push(hist[i])
        continue
      }
      const points = path(pp, p, t % 2147483647)
      for (let k = 1; k <= STEPS; k++) out.push([Math.round(t + span * k / STEPS), points[k]])
    }
    item.hist = out.slice(-5000)
  }
  if (state.stocks.misty) repairMisty(state.stocks.misty)
  state.smoothed = 2
  return true
}
