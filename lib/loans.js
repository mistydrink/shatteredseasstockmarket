import { announce } from './gram.js'
import { MarketError, hide, record, tied, totals } from './engine.js'

const fail = message => { throw new MarketError(message) }
const MAX = 1e13
const DAY = 864e5

export function lend(state, from, { to, amount, rate, due, secret }, now) {
  const user = state.users[from]
  if (!user) fail('No account')
  if (!Object.hasOwn(state.users, to) || to === from) fail('Pick someone to lend to')
  if (!Number.isSafeInteger(amount) || amount < 100 || amount > MAX) fail('Enter a valid amount')
  if (!Number.isInteger(rate) || rate < 0 || rate > 50000) fail('Pick interest from 0% to 500%')
  if (!Number.isSafeInteger(due) || due < now + 60000 || due > now + 90 * DAY) fail('Pick a due date within 90 days')
  if (amount > totals(state, user).free) fail(tied(state, user, amount))
  state.offers ??= []
  if (state.offers.filter(entry => entry.from === from).length >= 20) fail('You can have 20 offers out at once')
  const hidden = secret === true
  if (hidden) hide(state, user, from, amount, amount, now, to)
  state.offerId = (state.offerId ?? 0) + 1
  state.offers.push({ id: state.offerId, t: now, kind: 'loan', from, to, amount, rate, due, ...(hidden && { secret: true }) })
}

export const owes = (state, who) => (state.loans ?? []).some(loan => loan.borrower === who && loan.defaulted)

export function accept(state, deal, now) {
  const lender = state.users[deal.from]
  const borrower = state.users[deal.to]
  if (owes(state, deal.to)) fail('Pay off your overdue loan first')
  if (deal.due <= now) fail('That loan offer has expired')
  if (deal.amount > totals(state, lender).free) fail('They no longer have that money free')
  lender.cash -= deal.amount
  borrower.cash += deal.amount
  const owed = deal.amount + Math.floor(deal.amount * deal.rate / 10000)
  state.loans ??= []
  const hidden = deal.secret && { secret: true }
  state.loans.push({ id: deal.id, t: now, lender: deal.from, borrower: deal.to, principal: deal.amount, rate: deal.rate, owed, due: deal.due, ...hidden })
  if (!deal.secret) announce(state, { t: now, who: deal.from, kind: 'loan', other: deal.to, amount: deal.amount, rate: deal.rate, due: deal.due })
  record(lender, { t: now, side: 'lent', stock: null, qty: null, price: null, gain: -deal.amount, other: deal.to, ...hidden })
  record(borrower, { t: now, side: 'borrowed', stock: null, qty: null, price: null, gain: deal.amount, other: deal.from, ...hidden })
}

function close(state, loan) {
  state.loans.splice(state.loans.indexOf(loan), 1)
}

export function collect(state, loan, now, why) {
  const lender = state.users[loan.lender]
  const borrower = state.users[loan.borrower]
  const paid = Math.min(loan.owed, Math.max(0, totals(state, borrower).free))
  const hidden = loan.secret && { secret: true }
  if (paid > 0) {
    borrower.cash -= paid
    lender.cash += paid
    record(lender, { t: now, side: 'collected', stock: null, qty: null, price: null, gain: paid, other: loan.borrower, why, ...hidden })
    record(borrower, { t: now, side: 'charged', stock: null, qty: null, price: null, gain: -paid, other: loan.lender, why, ...hidden })
  }
  loan.owed -= paid
  if (!loan.owed) return close(state, loan)
  loan.defaulted = true
  loan.due = Math.min(loan.due, now)
}

export function repay(state, who, { id }, now) {
  const loan = state.loans?.find(entry => entry.id === id)
  if (!loan || loan.borrower !== who) fail('That loan is not yours to repay')
  const borrower = state.users[who]
  if (loan.owed > totals(state, borrower).free) fail(tied(state, borrower, loan.owed))
  borrower.cash -= loan.owed
  state.users[loan.lender].cash += loan.owed
  close(state, loan)
  const hidden = loan.secret && { secret: true }
  record(borrower, { t: now, side: 'repaid', stock: null, qty: null, price: null, gain: -loan.owed, other: loan.lender, ...hidden })
  record(state.users[loan.lender], { t: now, side: 'paid', stock: null, qty: null, price: null, gain: loan.owed, other: who, ...hidden })
}

export function callIn(state, who, { id }, now) {
  const loan = state.loans?.find(entry => entry.id === id)
  if (!loan || loan.lender !== who) fail('That loan is not yours to call in')
  collect(state, loan, now, 'called')
}
