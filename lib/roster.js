export const STOCKS = [
  { id: 'gold', name: 'Gold', full: 'Goldena' },
  { id: 'kah', name: 'Kah', full: 'Kahivi' },
  { id: 'kyl', name: 'Kyl' },
  { id: 'bag', name: 'Bag' },
  { id: 'bushgod', name: 'Bushgod' },
  { id: 'tonk', name: 'Tonk' },
  { id: 'jimmyb', name: 'Jimmyb' },
  { id: 'tally', name: 'Tally' },
  { id: 'jaco', name: 'Jaco' }
]

export const PLAYERS = STOCKS.filter(({ id }) => id !== 'bushgod')

export const START_PRICE = 1000
export const START_CASH = 1000000
