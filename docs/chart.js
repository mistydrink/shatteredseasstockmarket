const MIN_SPAN = 60000
const MAX_SPAN = 3650 * 864e5
const STEPS = [1e3, 5e3, 15e3, 3e4, 6e4, 3e5, 9e5, 18e5, 36e5, 108e5, 216e5, 432e5, 864e5, 1728e5, 6048e5, 2592e6, 7776e6, 15552e6, 31536e6]
const AXIS = 62
const FOOT = 28
const still = matchMedia('(prefers-reduced-motion: reduce)')

const pick = (list, value) => list.find(step => step >= value) ?? list.at(-1)

function priceStep(span, count) {
  const raw = span / count
  const base = 10 ** Math.floor(Math.log10(raw))
  return Math.max(1, pick([1, 2, 5, 10], raw / base) * base)
}

function label(t, step) {
  const d = new Date(t)
  if (step >= 2592e6) return d.toLocaleDateString([], { month: 'short', year: 'numeric' })
  if (step >= 864e5) return d.toLocaleDateString([], { month: 'short', day: 'numeric' })
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', ...(step < 6e4 && { second: '2-digit' }) })
}

export class Chart {
  constructor(host) {
    this.canvas = host.querySelector('canvas')
    this.ctx = this.canvas.getContext('2d')
    this.hist = []
    this.style = 'line'
    this.range = 0
    this.view = null
    this.hover = null
    this.offset = 0
    this.shown = null
    const css = getComputedStyle(document.documentElement)
    this.color = name => css.getPropertyValue(name).trim()
    new ResizeObserver(() => this.resize()).observe(host)
    this.listen()
    setInterval(() => { if (!document.hidden) this.draw() }, 1000)
  }

  now() { return Date.now() + this.offset }

  set(id, hist, serverNow) {
    this.offset = serverNow - Date.now()
    const target = hist.at(-1)[1]
    const from = id === this.id && this.shown !== null ? this.shown : target
    if (id !== this.id) this.view = null
    this.id = id
    this.hist = hist
    cancelAnimationFrame(this.frame)
    if (from === target || still.matches) {
      this.shown = target
      return this.draw()
    }
    const start = performance.now()
    const tick = time => {
      const k = Math.min(1, Math.max(0, (time - start) / 450))
      this.shown = from + (target - from) * (1 - (1 - k) ** 3)
      this.draw()
      if (k < 1) this.frame = requestAnimationFrame(tick)
    }
    this.frame = requestAnimationFrame(tick)
  }

  setRange(range) { this.range = range; this.view = null; this.draw() }
  setStyle(style) { this.style = style; this.draw() }

  bounds() {
    if (this.view) return this.view
    const now = this.now()
    const first = this.hist[0][0]
    const span = this.range || Math.max(MIN_SPAN, now - first)
    const start = this.range ? now - span : first
    return [start, start + span * 1.06]
  }

  move(a, b) {
    const now = this.now()
    const span = Math.min(MAX_SPAN, Math.max(MIN_SPAN, b - a))
    const end = Math.min(b, now + span * .5)
    this.view = [end - span, end]
    this.draw()
  }

  listen() {
    const c = this.canvas
    let drag = null
    const at = e => {
      const box = c.getBoundingClientRect()
      return { x: e.clientX - box.left, y: e.clientY - box.top }
    }
    c.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'touch') {
        drag = { x: e.clientX, view: [...this.bounds()] }
        c.setPointerCapture(e.pointerId)
      }
      this.hover = at(e)
      this.draw()
    })
    c.addEventListener('pointermove', e => {
      this.hover = at(e)
      if (!drag) return this.draw()
      const [a, b] = drag.view
      const shift = (drag.x - e.clientX) / (this.w - AXIS) * (b - a)
      this.move(a + shift, b + shift)
    })
    const end = () => { drag = null }
    c.addEventListener('pointerup', e => {
      end()
      if (e.pointerType === 'touch') { this.hover = null; this.draw() }
    })
    c.addEventListener('pointercancel', () => { end(); this.hover = null; this.draw() })
    c.addEventListener('pointerleave', () => { if (!drag) { this.hover = null; this.draw() } })
    c.addEventListener('dblclick', () => { this.view = null; this.draw() })
    c.addEventListener('wheel', e => {
      e.preventDefault()
      const [a, b] = this.bounds()
      const mid = a + (b - a) * Math.min(1, at(e).x / (this.w - AXIS))
      const zoom = Math.exp(Math.max(-120, Math.min(120, e.deltaY)) * .0018)
      this.move(mid - (mid - a) * zoom, mid + (b - mid) * zoom)
    }, { passive: false })
  }

  resize() {
    const box = this.canvas.parentElement.getBoundingClientRect()
    const dpr = devicePixelRatio || 1
    this.w = box.width
    this.h = box.height
    this.canvas.width = Math.round(this.w * dpr)
    this.canvas.height = Math.round(this.h * dpr)
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    this.draw()
  }

  priceAt(t) {
    if (!this.hist.length || t < this.hist[0][0]) return null
    let lo = 0
    let hi = this.hist.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (this.hist[mid][0] <= t) lo = mid
      else hi = mid - 1
    }
    return this.hist[lo][1]
  }

  candles(a, b, width) {
    const size = pick(STEPS, (b - a) / (width / 11))
    const now = this.now()
    const first = this.hist[0][0]
    const out = []
    let i = 0
    for (let t = Math.floor(Math.max(a, first) / size) * size; t < Math.min(b, now); t += size) {
      while (i < this.hist.length && this.hist[i][0] < t) i++
      const open = i ? this.hist[i - 1][1] : this.hist[0][1]
      const bar = { t, size, open, close: open, high: open, low: open }
      for (; i < this.hist.length && this.hist[i][0] < t + size; i++) {
        bar.close = i === this.hist.length - 1 ? this.shown : this.hist[i][1]
        bar.high = Math.max(bar.high, bar.close)
        bar.low = Math.min(bar.low, bar.close)
      }
      out.push(bar)
    }
    return out
  }

  draw() {
    if (!this.w || !this.hist.length) return
    const { ctx, w, h } = this
    const right = w - AXIS
    const foot = h - FOOT
    const [a, b] = this.bounds()
    const now = this.now()
    const X = t => (t - a) / (b - a) * right

    const points = []
    const before = this.priceAt(a)
    if (before !== null) points.push([a, before])
    this.hist.forEach(([t, p], i) => {
      if (t > a && t < b) points.push([t, i === this.hist.length - 1 ? this.shown : p])
    })
    if (this.hist.at(-1)[0] <= a && points.length) points[0][1] = this.shown

    const prices = points.length ? points.map(point => point[1]) : [this.shown]
    let low = Math.min(...prices)
    let high = Math.max(...prices)
    const pad = Math.max((high - low) * .14, high * .06, 10)
    low = Math.max(low - pad, low >= 0 ? -pad * .4 : low)
    high += pad
    const Y = p => 8 + (high - p) / (high - low) * (foot - 16)

    ctx.clearRect(0, 0, w, h)
    ctx.font = '500 11px Inter, -apple-system, sans-serif'
    ctx.textBaseline = 'middle'
    ctx.lineWidth = 1

    const ps = priceStep(high - low, Math.max(2, foot / 56))
    ctx.textAlign = 'center'
    for (let p = Math.ceil(Math.max(0, low) / ps) * ps; p <= high; p += ps) {
      const y = Math.round(Y(p)) + .5
      ctx.strokeStyle = 'rgba(255,255,255,.055)'
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(right, y)
      ctx.stroke()
      ctx.fillStyle = this.color('--soft')
      ctx.fillText((p / 100).toFixed(2), right + 2 + (AXIS - 6) / 2, y, AXIS - 12)
    }

    const ts = pick(STEPS, (b - a) / Math.max(2, right / 105))
    const zone = new Date().getTimezoneOffset() * 6e4
    ctx.textAlign = 'center'
    for (let t = Math.ceil((a - zone) / ts) * ts + zone; t < b; t += ts) {
      const x = Math.round(X(t)) + .5
      ctx.strokeStyle = 'rgba(255,255,255,.055)'
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x, foot)
      ctx.stroke()
      if (x < 30 || x > right - 30) continue
      ctx.fillStyle = this.color('--soft')
      ctx.fillText(label(t, ts), x, foot + FOOT / 2)
    }

    const rising = this.shown >= (points[0]?.[1] ?? this.shown)
    const tone = this.color(rising ? '--up' : '--down')
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, 0, right, foot)
    ctx.clip()
    const tip = Math.min(X(now), right)
    if (this.style === 'line' && points.length) {
      ctx.beginPath()
      ctx.moveTo(X(points[0][0]), Y(points[0][1]))
      for (let i = 1; i < points.length; i++) {
        ctx.lineTo(X(points[i][0]), Y(points[i - 1][1]))
        ctx.lineTo(X(points[i][0]), Y(points[i][1]))
      }
      ctx.lineTo(tip, Y(points.at(-1)[1]))
      ctx.strokeStyle = tone
      ctx.lineWidth = 2
      ctx.lineJoin = 'round'
      ctx.stroke()
      ctx.lineTo(tip, foot)
      ctx.lineTo(X(points[0][0]), foot)
      const fade = ctx.createLinearGradient(0, 0, 0, foot)
      fade.addColorStop(0, tone + '3d')
      fade.addColorStop(1, tone + '00')
      ctx.fillStyle = fade
      ctx.fill()
      if (now <= b) {
        ctx.beginPath()
        ctx.arc(tip, Y(this.shown), 4, 0, 7)
        ctx.fillStyle = tone
        ctx.fill()
      }
    }
    if (this.style === 'candles') {
      for (const bar of this.candles(a, b, right)) {
        const left = X(bar.t)
        const size = X(bar.t + bar.size) - left
        const mid = Math.round(left + size / 2) + .5
        const body = Math.max(1, Math.floor(size * .7))
        ctx.fillStyle = ctx.strokeStyle = this.color(bar.close >= bar.open ? '--up' : '--down')
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.moveTo(mid, Y(bar.high))
        ctx.lineTo(mid, Y(bar.low))
        ctx.stroke()
        const top = Y(Math.max(bar.open, bar.close))
        ctx.fillRect(mid - body / 2, top, body, Math.max(1.5, Y(Math.min(bar.open, bar.close)) - top))
      }
    }
    ctx.restore()

    const y = Y(this.shown)
    ctx.setLineDash([2, 4])
    ctx.lineWidth = 1
    ctx.strokeStyle = tone
    ctx.beginPath()
    ctx.moveTo(0, Math.round(y) + .5)
    ctx.lineTo(right, Math.round(y) + .5)
    ctx.stroke()
    ctx.setLineDash([])
    this.tag(right + 2, y, (this.shown / 100).toFixed(2), tone, '#000')

    const spot = this.hover
    if (!spot || spot.x > right || spot.y > foot || spot.x < 0 || spot.y < 0) return
    const t = a + spot.x / right * (b - a)
    const value = t <= now ? this.priceAt(t) : null
    const cy = value === null ? spot.y : Y(value)
    ctx.strokeStyle = 'rgba(255,255,255,.4)'
    ctx.setLineDash([4, 4])
    ctx.beginPath()
    ctx.moveTo(Math.round(spot.x) + .5, 0)
    ctx.lineTo(Math.round(spot.x) + .5, foot)
    ctx.moveTo(0, Math.round(cy) + .5)
    ctx.lineTo(right, Math.round(cy) + .5)
    ctx.stroke()
    ctx.setLineDash([])
    const price = value ?? low + (foot - 8 - spot.y) / (foot - 16) * (high - low)
    this.tag(right + 2, cy, (Math.max(0, price) / 100).toFixed(2), '#46464d', '#fff')
    const text = new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' })
    const wide = ctx.measureText(text).width + 18
    const tx = Math.max(0, Math.min(right - wide, spot.x - wide / 2))
    ctx.fillStyle = '#46464d'
    ctx.beginPath()
    ctx.roundRect(tx, foot + 3, wide, 22, 6)
    ctx.fill()
    ctx.fillStyle = '#fff'
    ctx.textAlign = 'center'
    ctx.fillText(text, tx + wide / 2, foot + 14.5)
  }

  tag(x, y, text, fill, ink) {
    const { ctx } = this
    ctx.fillStyle = fill
    ctx.beginPath()
    ctx.roundRect(x, y - 11, AXIS - 6, 22, 6)
    ctx.fill()
    ctx.fillStyle = ink
    ctx.textAlign = 'center'
    ctx.fillText(text, x + (AXIS - 6) / 2, y + .5, AXIS - 12)
  }
}
