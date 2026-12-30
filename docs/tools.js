const NEAR = 9
const COLOR = { up: '#30d158', down: '#ff5f57', level: '#64d2ff', order: '#ffd60a', text: '#f5f5f7' }

function gap(px, py, ax, ay, bx, by) {
  const dx = bx - ax
  const dy = by - ay
  const k = dx || dy ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy))) : 0
  return Math.hypot(px - ax - k * dx, py - ay - k * dy)
}

function pill(ctx, x, y, text, fill, ink, align = 'left') {
  ctx.font = '600 11px Inter, -apple-system, sans-serif'
  const wide = ctx.measureText(text).width + 14
  const left = align === 'right' ? x - wide : x
  ctx.fillStyle = fill
  ctx.beginPath()
  ctx.roundRect(left, y - 10, wide, 20, 6)
  ctx.fill()
  ctx.fillStyle = ink
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, left + 7, y + .5)
  return { left, wide }
}

export class Tools {
  constructor(chart, host, { save, remove, label }) {
    this.chart = chart
    this.host = host
    this.save = save
    this.remove = remove
    this.label = label
    this.mode = 'move'
    this.notes = []
    this.orders = []
    this.draft = null
    this.boxes = []
    chart.tool = this
    chart.paint = (ctx, view) => this.paint(ctx, view)
    chart.levels = () => [...this.orders.map(order => order.at), ...this.notes.filter(note => note.kind === 'level').map(note => note.p1)]
  }

  set(notes, orders) {
    this.notes = notes
    this.orders = orders
    this.chart.draw()
  }

  use(mode) {
    this.mode = mode
    this.draft = null
    this.typing?.remove()
    this.chart.canvas.style.touchAction = mode === 'move' ? '' : 'none'
    this.chart.canvas.style.cursor = { move: '', erase: 'pointer', text: 'text' }[mode] ?? 'crosshair'
    this.chart.draw()
  }

  down(at) {
    if (this.mode === 'move') return false
    if (this.mode === 'erase') {
      const hit = this.hit(at)
      if (hit) this.remove(hit.id)
      return true
    }
    if (this.mode === 'level') this.save({ kind: 'level', t1: at.t, p1: Math.max(0, at.p) })
    this.from = at
    if (this.mode === 'arrow') this.draft = { kind: 'arrow', t1: at.t, p1: Math.max(0, at.p), t2: at.t, p2: Math.max(0, at.p) }
    if (this.mode === 'text') this.write(at)
    this.chart.draw()
    return true
  }

  move(at) {
    if (!this.draft || !at) return
    this.draft.t2 = at.t
    this.draft.p2 = Math.max(0, at.p)
    this.chart.draw()
  }

  up(at) {
    const draft = this.draft
    this.draft = null
    if (draft && at && Math.hypot(at.x - this.from.x, at.y - this.from.y) > 8) this.save(draft)
    this.chart.draw()
  }

  write(at) {
    this.typing?.remove()
    const input = document.createElement('input')
    input.className = 'jot'
    input.maxLength = 40
    input.setAttribute('aria-label', 'Note')
    input.style.transform = `translate(${at.x}px, ${at.y - 16}px)`
    this.host.append(input)
    this.typing = input
    let done = false
    const finish = keep => {
      if (done) return
      done = true
      const text = input.value.trim()
      input.remove()
      this.typing = null
      if (keep && text) this.save({ kind: 'text', t1: at.t, p1: Math.max(0, at.p), text })
    }
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') finish(true)
      if (e.key === 'Escape') finish(false)
    })
    input.addEventListener('blur', () => {
      if (performance.now() - born < 300) return setTimeout(() => input.focus(), 0)
      finish(true)
    })
    const born = performance.now()
    setTimeout(() => input.focus(), 0)
  }

  hit({ x, y }) {
    return this.boxes.find(box => box.test(x, y)) ?? null
  }

  paint(ctx, { X, Y, right }) {
    this.boxes = []
    ctx.save()
    ctx.lineWidth = 2
    for (const order of this.orders) {
      const y = Math.round(Y(order.at)) + .5
      ctx.setLineDash([6, 5])
      ctx.strokeStyle = COLOR.order
      ctx.globalAlpha = .75
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(right, y)
      ctx.stroke()
      ctx.globalAlpha = 1
      ctx.setLineDash([])
      pill(ctx, right - 8, y, this.label(order), COLOR.order, '#1d1800', 'right')
    }
    for (const note of [...this.notes, ...(this.draft ? [this.draft] : [])]) {
      const x1 = X(note.t1)
      const y1 = Y(note.p1)
      if (note.kind === 'level') {
        const y = Math.round(y1) + .5
        ctx.strokeStyle = COLOR.level
        ctx.setLineDash([2, 4])
        ctx.beginPath()
        ctx.moveTo(0, y)
        ctx.lineTo(right, y)
        ctx.stroke()
        ctx.setLineDash([])
        pill(ctx, 8, y, (note.p1 / 100).toFixed(2), COLOR.level, '#00202c')
        this.boxes.push({ id: note.id, test: (px, py) => Math.abs(py - y) < NEAR })
      }
      if (note.kind === 'arrow') {
        const x2 = X(note.t2)
        const y2 = Y(note.p2)
        const color = note.p2 >= note.p1 ? COLOR.up : COLOR.down
        const turn = Math.atan2(y2 - y1, x2 - x1)
        ctx.strokeStyle = ctx.fillStyle = color
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.moveTo(x1, y1)
        ctx.lineTo(x2, y2)
        ctx.stroke()
        ctx.beginPath()
        ctx.moveTo(x2, y2)
        ctx.lineTo(x2 - 12 * Math.cos(turn - .45), y2 - 12 * Math.sin(turn - .45))
        ctx.lineTo(x2 - 12 * Math.cos(turn + .45), y2 - 12 * Math.sin(turn + .45))
        ctx.closePath()
        ctx.fill()
        this.boxes.push({ id: note.id, test: (px, py) => gap(px, py, x1, y1, x2, y2) < NEAR })
      }
      if (note.kind === 'text') {
        const { left, wide } = pill(ctx, x1, y1, note.text, 'rgb(44 44 50 / .92)', COLOR.text)
        this.boxes.push({ id: note.id, test: (px, py) => px >= left && px <= left + wide && Math.abs(py - y1) < 12 })
      }
    }
    ctx.restore()
  }
}
