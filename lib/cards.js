import { randomInt } from 'node:crypto'

export function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[list[i], list[j]] = [list[j], list[i]]
  }
  return list
}

export const deck = (decks = 1) => shuffle(Array.from({ length: 52 * decks }, (_, i) => i % 52))

export const rank = card => card % 13

export const pick = list => list[randomInt(list.length)]

export function hand(cards) {
  let value = 0
  let aces = 0
  for (const card of cards) {
    const r = rank(card)
    value += r === 0 ? 11 : Math.min(10, r + 1)
    if (r === 0) aces++
  }
  while (value > 21 && aces) {
    value -= 10
    aces--
  }
  return { value, soft: aces > 0 }
}

export const dealerStops = cards => {
  const { value, soft } = hand(cards)
  return value > 17 || (value === 17 && !soft)
}

export function dealerTo(start, accept) {
  const ranks = shuffle([...Array(13).keys()])
  const search = cards => {
    if (hand(cards).value > 21) return accept(hand(cards).value) ? cards : null
    if (cards.length >= 2 && dealerStops(cards)) return accept(hand(cards).value) ? cards : null
    if (cards.length > 7) return null
    for (const r of shuffle([...ranks])) {
      const found = search([...cards, r + 13 * randomInt(4)])
      if (found) return found
    }
    return null
  }
  return search(start)
}

const high = r => (r === 0 ? 14 : r + 1)

function five(cards) {
  const values = cards.map(card => high(rank(card))).sort((a, b) => b - a)
  const suits = cards.map(card => Math.floor(card / 13) % 4)
  const flush = suits.every(suit => suit === suits[0])
  const unique = [...new Set(values)]
  let straight = 0
  if (unique.length === 5) {
    if (unique[0] - unique[4] === 4) straight = unique[0]
    else if (unique.join() === '14,5,4,3,2') straight = 5
  }
  const counts = Object.entries(values.reduce((all, v) => ({ ...all, [v]: (all[v] ?? 0) + 1 }), {})).map(([v, n]) => [n, Number(v)]).sort((a, b) => b[0] - a[0] || b[1] - a[1])
  const kickers = counts.map(([, v]) => v)
  if (straight && flush) return [8, straight]
  if (counts[0][0] === 4) return [7, ...kickers]
  if (counts[0][0] === 3 && counts[1][0] === 2) return [6, ...kickers]
  if (flush) return [5, ...values]
  if (straight) return [4, straight]
  if (counts[0][0] === 3) return [3, ...kickers]
  if (counts[0][0] === 2 && counts[1][0] === 2) return [2, ...kickers]
  if (counts[0][0] === 2) return [1, ...kickers]
  return [0, ...values]
}

export const compare = (a, b) => {
  for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) - (b[i] ?? 0)
  return 0
}

export function best(cards) {
  let top = null
  const n = cards.length
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) for (let d = c + 1; d < n; d++) for (let e = d + 1; e < n; e++) {
    const score = five([cards[a], cards[b], cards[c], cards[d], cards[e]])
    if (!top || compare(score, top) > 0) top = score
  }
  return top
}

export function handRank(cards) {
  if (cards.length >= 5) return best(cards)[0]
  const ranks = cards.map(rank)
  const counts = Object.values(ranks.reduce((all, r) => ({ ...all, [r]: (all[r] ?? 0) + 1 }), {})).sort((a, b) => b - a)
  if (counts[0] === 4) return 7
  if (counts[0] === 3) return 3
  if (counts[0] === 2 && counts[1] === 2) return 2
  if (counts[0] === 2) return 1
  return 0
}

export { HANDS } from '../docs/hands.js'
