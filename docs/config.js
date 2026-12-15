const BACKEND = 'https://shatteredseasstockmarket.vercel.app'

export const API = location.hostname.endsWith('.github.io') ? BACKEND : ''
