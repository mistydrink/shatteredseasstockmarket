import { create, totals, trade } from '../lib/engine.js'

export { create, totals }

export const order = (state, side, qty, stock = 'tonk', user = 'a') =>
  trade(state, user, { side, stock, qty: qty * 100, price: state.stocks[stock].price }, 1)
