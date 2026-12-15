import { createHandler } from '../lib/handler.js'
import { openStore } from '../lib/store.js'

export default createHandler(openStore())
