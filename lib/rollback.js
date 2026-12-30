const CASH_SIDES = new Set(['taxed', 'boost', 'sent', 'received', 'lent', 'borrowed', 'collected', 'charged', 'repaid', 'paid', 'hid', 'predicted', 'predicted won', 'refunded'])

function position(user, stock) {
  return user.pos[stock] ?? (user.pos[stock] = { q: 0, basis: 0 })
}

function undo(user, entry, problems) {
  const value = (entry.qty ?? 0) * (entry.price ?? 0)
  const pos = entry.stock ? position(user, entry.stock) : null
  switch (entry.side) {
    case 'buy':
      user.cash += value
      pos.q -= entry.qty
      pos.basis -= value
      break
    case 'short':
      user.cash -= value
      pos.q += entry.qty
      pos.basis -= value
      break
    case 'sell':
      user.cash -= value
      pos.q += entry.qty
      pos.basis += value - entry.gain
      break
    case 'cover':
      user.cash += value
      pos.q -= entry.qty
      pos.basis += entry.gain + value
      break
    case 'gave':
      user.cash -= value
      pos.q += entry.qty
      pos.basis += value - entry.gain
      break
    case 'got':
      user.cash += value
      pos.q -= entry.qty
      pos.basis -= value
      break
    case 'bailout':
      pos.q -= entry.qty
      pos.basis -= value
      break
    case 'missed':
      break
    case 'liquidated':
      problems.push(`liquidated ${entry.stock} at ${entry.t}`)
      break
    default:
      if (CASH_SIDES.has(entry.side)) user.cash -= entry.gain
      else problems.push(`unknown ${entry.side} at ${entry.t}`)
  }
  if (pos && !pos.q) delete user.pos[entry.stock]
}

function casinoSince(user, cutoff, problems) {
  const curve = user.earn?.curve ?? []
  const bets = user.bets ?? []
  const recent = bets.filter(bet => bet.t >= cutoff)
  if (recent.length === bets.length && bets.length >= 30) {
    if (curve.length && curve[0][0] < cutoff) {
      let before = curve[0][2]
      for (const point of curve) if (point[0] < cutoff) before = point[2]
      return user.earn.casino - before
    }
    problems.push('casino history does not reach back far enough')
  }
  return recent.reduce((sum, bet) => sum + bet.pay - bet.bet, 0)
}

export function rollback(state, { cutoff, gut, stocks, tax }, now) {
  const report = {}
  for (const [id, user] of Object.entries(state.users)) {
    if (id === 'admin') continue
    const before = { cash: user.cash, pos: structuredClone(user.pos) }
    const problems = []
    if (gut.includes(id)) {
      user.cash = 0
      user.pos = {}
    } else {
      const covered = user.log.length < 60 || user.log.at(-1).t < cutoff
      if (!covered) problems.push('activity log does not reach back far enough')
      for (const entry of user.log.filter(item => item.t >= cutoff)) undo(user, entry, problems)
      user.cash -= casinoSince(user, cutoff, problems)
      for (const [stock, pos] of Object.entries(user.pos)) {
        if (!pos.q) delete user.pos[stock]
        else if (pos.basis < 0) pos.basis = 0
      }
    }
    user.orders = (user.orders ?? []).filter(order => order.t < cutoff && !gut.includes(id))
    user.log = user.log.filter(entry => entry.t < cutoff)
    user.bets = (user.bets ?? []).filter(bet => bet.t < cutoff)
    if (gut.includes(id)) {
      user.log = []
      user.bets = []
      if (tax) user.tax = { rate: tax.rate, left: tax.trades }
    }
    delete user.earn
    delete user.mines
    delete user.hand
    report[id] = { before, after: { cash: user.cash, pos: structuredClone(user.pos) }, problems }
  }
  const prices = {}
  for (const id of stocks) {
    const item = state.stocks[id]
    let at = item.hist[0][1]
    for (const [t, price] of item.hist) if (t < cutoff) at = price
    prices[id] = { from: item.price, to: at }
    item.hist = item.hist.filter(([t]) => t < cutoff)
    item.hist.push([now, at])
    item.price = at
    delete item.ramp
  }
  state.offers = (state.offers ?? []).filter(offer => offer.t < cutoff)
  state.loans = (state.loans ?? []).filter(loan => loan.t < cutoff && !gut.includes(loan.lender) && !gut.includes(loan.borrower))
  const noisy = new Set(['trade', 'thesis', 'win', 'deal', 'loan', 'rank'])
  state.posts = (state.posts ?? []).filter(entry => entry.t < cutoff || !noisy.has(entry.kind))
  for (const market of state.markets ?? []) {
    if (market.status === 'settled' || market.status === 'void') continue
    market.bets = market.bets.filter(bet => bet.t < cutoff && !gut.includes(bet.who))
    market.pool = market.options.map((_, i) => market.bets.filter(bet => bet.option === i).reduce((sum, bet) => sum + bet.amount, 0))
  }
  return { report, prices }
}

export function resetAll(state, { cutoff, cash, price, keep, tax }, now) {
  const report = {}
  for (const [id, user] of Object.entries(state.users)) {
    if (id === 'admin') continue
    report[id] = { before: { cash: user.cash, pos: structuredClone(user.pos) }, after: { cash } }
    user.cash = cash
    user.pos = {}
    user.orders = []
    user.log = []
    user.bets = []
    delete user.earn
    delete user.mines
    delete user.bj
    delete user.tax
    if (tax?.who?.includes(id)) user.tax = { rate: tax.rate, left: tax.trades }
  }
  const prices = {}
  for (const [id, item] of Object.entries(state.stocks)) {
    if (keep.includes(id)) continue
    prices[id] = { from: item.price, to: price }
    item.hist = item.hist.filter(([t]) => t < cutoff)
    item.hist.push([now, price])
    item.price = price
    delete item.ramp
  }
  state.offers = []
  state.loans = []
  for (const market of state.markets ?? []) {
    if (market.status === 'settled' || market.status === 'void') continue
    market.status = 'void'
    market.bets = []
    market.pool = market.options.map(() => 0)
  }
  const noisy = new Set(['trade', 'thesis', 'win', 'deal', 'loan', 'rank'])
  state.posts = (state.posts ?? []).filter(entry => entry.t < cutoff || !noisy.has(entry.kind))
  state.feed = []
  return { report, prices }
}
