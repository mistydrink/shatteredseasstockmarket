export const W = 1280
export const H = 720
export const LENGTH = 6.5
export const PANEL = 560

const clamp = v => Math.max(0, Math.min(1, v))
const span = (t, a, b) => clamp((t - a) / (b - a))
const out = p => 1 - (1 - p) ** 3
const back = p => Math.max(0, 1 + 2.7 * (p - 1) ** 3 + 1.7 * (p - 1) ** 2)
const shekels = n => `${n < 0 ? '−' : '+'}₪${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const plain = n => `₪${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

function rng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function round(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
}

export function sparks(seed) {
  const next = rng(seed)
  return Array.from({ length: 70 }, () => ({ a: next() * Math.PI * 2, v: 260 + next() * 520, s: 2 + next() * 5, hue: next() }))
}


export function cover(ctx, source, sw, sh) {
  const scale = Math.max(W / sw, H / sh)
  const w = sw * scale
  const h = sh * scale
  ctx.drawImage(source, (W - w) / 2, (H - h) / 2, w, h)
}

function face(ctx, d, x, y, r) {
  ctx.save()
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fillStyle = d.color ?? '#0a84ff'
  ctx.fill()
  ctx.clip()
  if (d.picture) ctx.drawImage(d.picture, x - r, y - r, r * 2, r * 2)
  else {
    ctx.fillStyle = '#06171d'
    ctx.font = `700 ${Math.round(r * .8)}px Inter, system-ui, sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(d.name.slice(0, 2), x, y + 1)
  }
  ctx.restore()
}

export function overlay(ctx, d, t, extra = {}) {
  const up = d.pnl >= 0
  const tone = extra.tone ?? (up ? '#2ee59d' : '#ff5f57')
  const ink = up ? '#03231a' : '#2a0504'
  ctx.save()
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  if (extra.source) {
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, 0, PANEL, H)
    ctx.clip()
    ctx.filter = 'blur(22px) brightness(.62)'
    cover(ctx, extra.source, extra.width, extra.height)
    ctx.restore()
  } else if (!extra.clear) {
    ctx.fillStyle = 'rgba(0, 0, 0, .38)'
    ctx.fillRect(0, 0, PANEL, H)
  }
  ctx.fillStyle = 'rgba(255, 255, 255, .14)'
  ctx.fillRect(PANEL - 1, 0, 1, H)

  const a = out(span(t, 0, .6))
  ctx.globalAlpha = a
  if (extra.mark) ctx.drawImage(extra.mark, 34, 28, 40, 40)
  ctx.font = '650 30px Inter, system-ui, sans-serif'
  ctx.fillStyle = '#fff'
  ctx.textAlign = 'right'
  ctx.fillText('Shattered Seas', W - 36, 60)
  ctx.textAlign = 'left'

  const slide = out(span(t, .15, .8))
  ctx.translate(-30 * (1 - slide), 0)
  ctx.globalAlpha = slide
  ctx.font = '700 34px Inter, system-ui, sans-serif'
  ctx.fillText(`${d.verb ?? 'SOLD'} ${d.ticker}`, 40, 132)

  const count = out(span(t, .3, 1.6))
  const big = shekels(d.pnl * count)
  ctx.font = '800 76px Inter, system-ui, sans-serif'
  const full = ctx.measureText(shekels(d.pnl)).width
  const pop = back(span(t, .25, .75))
  ctx.save()
  ctx.translate(40, 152)
  ctx.scale(pop, pop)
  ctx.fillStyle = tone
  ctx.fillRect(0, 0, full + 40, 100)
  ctx.fillStyle = ink
  ctx.fillText(big, 20, 78)
  ctx.restore()

  const rows = [['Profit', `${d.pct >= 0 ? '+' : ''}${d.pct.toFixed(2)}%`, tone], ['Bought', plain(d.entry), '#fff'], ['Sold', plain(d.exit), '#fff'], ['Shares', d.qty.toLocaleString('en-US', { maximumFractionDigits: 2 }), '#fff']]
  rows.forEach(([k, v, c], i) => {
    const r = out(span(t, .7 + i * .12, 1.2 + i * .12))
    ctx.globalAlpha = r
    ctx.font = '500 28px Inter, system-ui, sans-serif'
    ctx.fillStyle = '#fff'
    ctx.fillText(k, 52, 310 + i * 48 + 10 * (1 - r))
    ctx.font = '600 28px Inter, system-ui, sans-serif'
    ctx.fillStyle = c
    ctx.fillText(v, 260, 310 + i * 48 + 10 * (1 - r))
  })

  if (extra.line && d.path?.length > 1) {
    ctx.globalAlpha = 1
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    const fade = ctx.createLinearGradient(0, H - 240, 0, H)
    fade.addColorStop(0, 'rgba(0, 0, 0, 0)')
    fade.addColorStop(1, `rgba(0, 0, 0, ${.55 * out(span(t, .4, 1))})`)
    ctx.fillStyle = fade
    ctx.fillRect(PANEL, H - 240, W - PANEL, 240)
    const pts = d.path
    const lo = Math.min(...pts)
    const hi = Math.max(...pts)
    const x0 = PANEL + 40
    const x1 = W - 48
    const y0 = H - 210
    const y1 = H - 46
    const px = i => x0 + i / (pts.length - 1) * (x1 - x0)
    const py = v => y1 - (v - lo) / Math.max(1e-9, hi - lo) * (y1 - y0)
    const upto = out(span(t, .6, 2.4)) * (pts.length - 1)
    if (upto > 0) {
      const whole = Math.floor(upto)
      const frac = upto - whole
      const ex = whole < pts.length - 1 ? px(whole) + (px(whole + 1) - px(whole)) * frac : px(whole)
      const ey = whole < pts.length - 1 ? py(pts[whole]) + (py(pts[whole + 1]) - py(pts[whole])) * frac : py(pts[whole])
      const area = ctx.createLinearGradient(0, y0, 0, y1)
      area.addColorStop(0, up ? 'rgba(46, 229, 157, .35)' : 'rgba(255, 95, 87, .35)')
      area.addColorStop(1, 'rgba(0, 0, 0, 0)')
      ctx.beginPath()
      ctx.moveTo(px(0), y1)
      for (let i = 0; i <= whole; i++) ctx.lineTo(px(i), py(pts[i]))
      ctx.lineTo(ex, ey)
      ctx.lineTo(ex, y1)
      ctx.closePath()
      ctx.fillStyle = area
      ctx.fill()
      ctx.beginPath()
      for (let i = 0; i <= whole; i++) ctx[i ? 'lineTo' : 'moveTo'](px(i), py(pts[i]))
      ctx.lineTo(ex, ey)
      ctx.strokeStyle = tone
      ctx.lineWidth = 4
      ctx.lineJoin = 'round'
      ctx.shadowColor = tone
      ctx.shadowBlur = 16
      ctx.stroke()
      ctx.shadowBlur = 0
      ctx.beginPath()
      ctx.arc(ex, ey, 7, 0, Math.PI * 2)
      ctx.fillStyle = '#fff'
      ctx.fill()
    }
  }

  const me = out(span(t, 1.2, 1.8))
  ctx.globalAlpha = me
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  face(ctx, d, 66, 548, 26)
  ctx.font = '650 34px Inter, system-ui, sans-serif'
  ctx.fillStyle = '#fff'
  ctx.fillText(`@${d.handle ?? d.name}`, 104, 560)
  ctx.restore()
}

export function draw(ctx, d, t, extra = {}) {
  const up = d.pnl >= 0
  const tone = up ? '#30d158' : '#ff5f57'
  const glow = up ? 'rgba(48, 209, 88, ' : 'rgba(255, 95, 87, '
  ctx.save()
  ctx.clearRect(0, 0, W, H)

  const sky = ctx.createLinearGradient(0, 0, 0, H)
  sky.addColorStop(0, '#050b14')
  sky.addColorStop(1, '#0a1d2e')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, W, H)

  const halo = ctx.createRadialGradient(W * .72, H * .42, 0, W * .72, H * .42, 620)
  halo.addColorStop(0, glow + (.22 * out(span(t, .2, 2.4))) + ')')
  halo.addColorStop(1, glow + '0)')
  ctx.fillStyle = halo
  ctx.fillRect(0, 0, W, H)

  for (let layer = 0; layer < 4; layer++) {
    const base = H * (.74 + layer * .07)
    ctx.beginPath()
    ctx.moveTo(0, H)
    for (let x = 0; x <= W; x += 16) {
      const y = base + Math.sin(x / (170 - layer * 22) + t * (1.1 + layer * .35) + layer) * (10 + layer * 4) + Math.sin(x / 61 - t * 2 + layer * 2) * 3
      ctx.lineTo(x, y)
    }
    ctx.lineTo(W, H)
    ctx.closePath()
    ctx.fillStyle = `rgba(${14 + layer * 6}, ${44 + layer * 12}, ${70 + layer * 14}, ${.45 + layer * .14})`
    ctx.fill()
  }

  const next = rng(7)
  for (let i = 0; i < 60; i++) {
    const x = next() * W
    const y = next() * H * .62
    const flicker = .35 + .65 * Math.abs(Math.sin(t * (1 + next() * 2) + i))
    ctx.fillStyle = `rgba(255, 255, 255, ${.5 * flicker * out(span(t, 0, 1))})`
    ctx.fillRect(x, y, 2, 2)
  }

  const head = out(span(t, .25, 1))
  ctx.globalAlpha = head
  ctx.translate(-40 * (1 - head), 0)
  const fx = 84
  const fy = 92
  ctx.save()
  ctx.beginPath()
  ctx.arc(fx, fy, 34, 0, Math.PI * 2)
  ctx.closePath()
  ctx.fillStyle = d.color ?? '#0a84ff'
  ctx.fill()
  ctx.clip()
  if (d.picture) ctx.drawImage(d.picture, fx - 34, fy - 34, 68, 68)
  else {
    ctx.fillStyle = '#06171d'
    ctx.font = '700 26px Inter, system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(d.name.slice(0, 2), fx, fy + 1)
  }
  ctx.restore()
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = '#f5f5f7'
  ctx.font = '700 30px Inter, system-ui, sans-serif'
  ctx.fillText(d.name, 136, 88)
  ctx.fillStyle = '#8fa3b5'
  ctx.font = '500 20px Inter, system-ui, sans-serif'
  ctx.fillText(d.when, 136, 118)
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalAlpha = 1

  const tag = out(span(t, .45, 1.2))
  ctx.globalAlpha = tag
  ctx.font = '700 26px Inter, system-ui, sans-serif'
  const label = d.ticker
  const lw = ctx.measureText(label).width + 44
  const tx = W - 70 - lw
  round(ctx, tx, 66 - 20 * (1 - tag), lw, 52, 26)
  ctx.fillStyle = 'rgba(255, 255, 255, .08)'
  ctx.fill()
  ctx.fillStyle = '#f5f5f7'
  ctx.fillText(label, tx + 22, 101 - 20 * (1 - tag))
  ctx.globalAlpha = 1

  const cx = 720
  const cy = 200
  const cw = 490
  const ch = 220
  const pts = d.path
  const lo = Math.min(...pts)
  const hi = Math.max(...pts)
  const px = i => cx + i / (pts.length - 1) * cw
  const py = v => cy + ch - (v - lo) / Math.max(1e-9, hi - lo) * ch
  const drawn = out(span(t, .9, 2.8))
  const upto = drawn * (pts.length - 1)
  if (drawn > 0) {
    const fill = ctx.createLinearGradient(0, cy, 0, cy + ch)
    fill.addColorStop(0, glow + '.32)')
    fill.addColorStop(1, glow + '0)')
    ctx.beginPath()
    ctx.moveTo(px(0), cy + ch)
    let lx = px(0)
    let ly = py(pts[0])
    for (let i = 0; i <= Math.floor(upto); i++) {
      lx = px(i)
      ly = py(pts[i])
      ctx.lineTo(lx, ly)
    }
    const frac = upto - Math.floor(upto)
    if (frac && Math.ceil(upto) < pts.length) {
      lx = px(Math.floor(upto)) + (px(Math.ceil(upto)) - px(Math.floor(upto))) * frac
      ly = py(pts[Math.floor(upto)]) + (py(pts[Math.ceil(upto)]) - py(pts[Math.floor(upto)])) * frac
      ctx.lineTo(lx, ly)
    }
    ctx.lineTo(lx, cy + ch)
    ctx.closePath()
    ctx.fillStyle = fill
    ctx.fill()

    ctx.beginPath()
    for (let i = 0; i <= Math.floor(upto); i++) ctx[i ? 'lineTo' : 'moveTo'](px(i), py(pts[i]))
    ctx.lineTo(lx, ly)
    ctx.strokeStyle = tone
    ctx.lineWidth = 4
    ctx.lineJoin = 'round'
    ctx.shadowColor = tone
    ctx.shadowBlur = 18
    ctx.stroke()
    ctx.shadowBlur = 0

    for (const [i, word] of [[0, d.open], [pts.length - 1, d.close]]) {
      if (upto < i - .01) continue
      const pop = back(span(t, .9 + i / (pts.length - 1) * 1.9, 1.25 + i / (pts.length - 1) * 1.9))
      ctx.beginPath()
      ctx.arc(px(i), py(pts[i]), 9 * pop, 0, Math.PI * 2)
      ctx.fillStyle = '#fff'
      ctx.fill()
      ctx.beginPath()
      ctx.arc(px(i), py(pts[i]), 5 * pop, 0, Math.PI * 2)
      ctx.fillStyle = tone
      ctx.fill()
      ctx.globalAlpha = clamp(pop)
      ctx.font = '600 18px Inter, system-ui, sans-serif'
      ctx.fillStyle = '#c8d4de'
      ctx.textAlign = i ? 'right' : 'left'
      ctx.fillText(word, px(i) + (i ? -14 : 14), py(pts[i]) + (py(pts[i]) < cy + 30 ? 30 : -16))
      ctx.globalAlpha = 1
      ctx.textAlign = 'left'
    }
  }

  const count = out(span(t, 1.4, 3.3))
  const money = d.pnl * count
  const pop = t < 3.3 ? 1 : 1 + .06 * Math.sin(Math.min(1, (t - 3.3) / .35) * Math.PI)
  ctx.save()
  ctx.translate(84, 330)
  ctx.scale(pop, pop)
  ctx.globalAlpha = out(span(t, 1.2, 1.7))
  ctx.font = '800 96px Inter, system-ui, sans-serif'
  const fit = Math.min(96, 96 * 560 / ctx.measureText(shekels(d.pnl)).width)
  ctx.font = `800 ${fit.toFixed(1)}px Inter, system-ui, sans-serif`
  ctx.fillStyle = tone
  ctx.shadowColor = glow + '.6)'
  ctx.shadowBlur = 30 * count
  ctx.fillText(shekels(money), 0, 0)
  ctx.restore()

  const pill = back(span(t, 2.9, 3.4))
  if (pill > 0) {
    ctx.save()
    ctx.translate(84, 368)
    ctx.scale(pill, pill)
    ctx.font = '700 30px Inter, system-ui, sans-serif'
    const text = `${d.pct >= 0 ? '+' : ''}${d.pct.toFixed(1)}%`
    const w = ctx.measureText(text).width + 40
    round(ctx, 0, 0, w, 52, 26)
    ctx.fillStyle = tone
    ctx.fill()
    ctx.fillStyle = up ? '#03210c' : '#2a0504'
    ctx.fillText(text, 20, 37)
    ctx.restore()
  }

  const row = out(span(t, 2.2, 3))
  ctx.globalAlpha = row
  const cells = [['Bought', plain(d.entry)], ['Sold', plain(d.exit)], ['Shares', d.qty.toLocaleString('en-US', { maximumFractionDigits: 2 })]]
  cells.forEach(([k, v], i) => {
    const x = 84 + i * 190
    const y = 500 + 18 * (1 - row)
    ctx.font = '500 19px Inter, system-ui, sans-serif'
    ctx.fillStyle = '#8fa3b5'
    ctx.fillText(k, x, y)
    ctx.font = '700 28px Inter, system-ui, sans-serif'
    ctx.fillStyle = '#f5f5f7'
    ctx.fillText(v, x, y + 38)
  })
  ctx.globalAlpha = 1

  if (t > 3.3 && up) {
    const burst = (t - 3.3) / 1.6
    if (burst < 1) {
      for (const s of extra.sparks ?? []) {
        const r = s.v * out(burst)
        const x = 84 + 300 + Math.cos(s.a) * r
        const y = 300 + Math.sin(s.a) * r * .6 + 160 * burst * burst
        ctx.globalAlpha = 1 - burst
        ctx.fillStyle = s.hue > .5 ? '#ffd60a' : tone
        ctx.fillRect(x, y, s.s, s.s)
      }
      ctx.globalAlpha = 1
    }
  }

  const sweep = span(t, 3.6, 4.6)
  if (sweep > 0 && sweep < 1) {
    const sx = -300 + sweep * (W + 600)
    const shine = ctx.createLinearGradient(sx - 160, 0, sx + 160, 0)
    shine.addColorStop(0, 'rgba(255,255,255,0)')
    shine.addColorStop(.5, 'rgba(255,255,255,.08)')
    shine.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = shine
    ctx.fillRect(0, 0, W, H)
  }

  const brand = out(span(t, .6, 1.4))
  ctx.globalAlpha = brand * .9
  if (extra.mark) ctx.drawImage(extra.mark, W - 300, H - 78, 34, 34)
  ctx.font = '650 24px Inter, system-ui, sans-serif'
  ctx.fillStyle = '#f5f5f7'
  ctx.fillText('Shattered Seas', W - 254, H - 52)
  ctx.globalAlpha = 1
  ctx.restore()
}

export async function record(d, extra = {}) {
  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H })
  const ctx = canvas.getContext('2d')
  const stream = canvas.captureStream(30)
  const type = ['video/mp4;codecs=avc1', 'video/webm;codecs=vp9', 'video/webm'].find(kind => MediaRecorder.isTypeSupported(kind))
  const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 6e6 })
  const chunks = []
  recorder.ondataavailable = e => e.data.size && chunks.push(e.data)
  const done = new Promise(resolve => { recorder.onstop = resolve })
  const all = { ...extra, sparks: sparks(d.pnl | 0) }
  draw(ctx, d, 0, all)
  recorder.start()
  const start = performance.now()
  await new Promise(resolve => {
    const frame = () => {
      const t = (performance.now() - start) / 1000
      draw(ctx, d, Math.min(t, LENGTH), all)
      if (t < LENGTH) requestAnimationFrame(frame)
      else resolve()
    }
    requestAnimationFrame(frame)
  })
  recorder.stop()
  await done
  return new Blob(chunks, { type: type.split(';')[0] })
}
