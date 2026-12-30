import { PLINKO } from './plinko.js?v=6ee5ff42'

export const EDGE = 800
export const EDGE_MIN = 100
export const EDGE_MAX = 2500
export const WHEEL_SIZE = 30

const back = edge => (10000 - edge) / 10000

function choose(n, k) {
  if (k < 0 || k > n) return 0
  let out = 1
  for (let i = 0; i < k; i++) out = out * (n - i) / (i + 1)
  return out
}

export const plinkoTable = (risk, rows, edge) => PLINKO[risk]?.[rows]?.map(m => Math.floor(m * back(edge) / .99))

export const diceMult = (chance, edge) => Math.floor((10000 - edge) * 10000 / chance)

export const limboChance = (target, edge) => back(edge) * 100 / target

export const limboResult = (r, edge) => Math.min(1000000, Math.max(100, Math.floor((10000 - edge) / 100 / (1 - r))))

export const minesMult = (mines, safe, edge) => Math.floor((10000 - edge) * choose(25, safe) / choose(25 - mines, safe))

export function kenoTable(picks, edge) {
  const p = k => choose(10, k) * choose(30, picks - k) / choose(40, picks)
  const least = Math.max(1, Math.ceil(picks / 2))
  const raw = Array.from({ length: picks + 1 }, (_, k) => (k >= least ? (1 / p(k)) ** .85 : 0))
  const cap = 10000
  let scale = back(edge) / raw.reduce((sum, w, k) => sum + w * p(k), 0)
  for (let i = 0; i < 4; i++) {
    const capped = raw.reduce((sum, w, k) => sum + (w * scale >= cap ? cap * p(k) : 0), 0)
    const free = raw.reduce((sum, w, k) => sum + (w * scale < cap ? w * p(k) : 0), 0)
    if (!free) break
    scale = (back(edge) - capped) / free
  }
  return raw.map(w => Math.floor(Math.min(cap, w * scale) * 100))
}

const SHAPES = {
  low: [[0, 6], [12, 18], [15, 6]],
  medium: [[0, 15], [15, 6], [17, 3], [20, 3], [30, 2], [40, 1]],
  high: [[0, 29], [10, 1]]
}

export function wheelSegments(risk, edge) {
  const shape = SHAPES[risk]
  if (!shape) return null
  const ev = shape.reduce((sum, [m, n]) => sum + m * n, 0) / WHEEL_SIZE / 10
  const scale = back(edge) / ev
  const zeros = shape.find(([m]) => m === 0)?.[1] ?? 0
  const prizes = shape.filter(([m]) => m > 0).flatMap(([m, n]) => Array(n).fill(Math.floor(m * scale * 10)))
  const out = []
  let z = zeros
  let given = 0
  for (let i = 0; i < WHEEL_SIZE; i++) {
    const wantPrize = given < prizes.length && (z === 0 || (i * prizes.length) / WHEEL_SIZE >= given)
    if (wantPrize) out.push(prizes[given++])
    else { out.push(0); z-- }
  }
  return out
}
