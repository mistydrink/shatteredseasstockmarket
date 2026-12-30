const NEAR = 30
const CHIP = 68
const RISE = { buy: 1, cover: 1, bailout: 1, boost: 2, sell: -1, short: -1, liquidated: -1, news: 3 }
const ARROW = {
  1: '<svg viewBox="0 0 10 10"><path d="M5 1.500 9 8H1z"/></svg>',
  '-1': '<svg viewBox="0 0 10 10"><path d="M5 8.500 1 2h8z"/></svg>',
  2: '<svg viewBox="0 0 10 10"><path d="M5 .500 9.500 5H7v4.500H3V5H.500z"/></svg>',
  3: '<svg viewBox="0 0 10 10"><path d="M1.500 2h5.500v6H2.500a1 1 0 0 1-1-1zM7 4h1.500v3a1 1 0 0 1-1 1H7M3 3.800h2.500M3 5.300h2.500"/></svg>'
}
const KIND = { 1: 'rise', '-1': 'fall', 2: 'lift', 3: 'news' }

export class Marks {
  constructor(host, chart, { face, line }) {
    this.host = host
    this.chart = chart
    this.face = face
    this.line = line
    this.trades = []
    this.stakes = []
    this.on = true
    this.layer = host.appendChild(Object.assign(document.createElement('div'), { className: 'marks' }))
    this.held = this.layer.appendChild(document.createElement('div'))
    this.dots = this.layer.appendChild(document.createElement('div'))
    this.tale = host.appendChild(Object.assign(document.createElement('div'), { className: 'tale' }))
    const open = e => {
      const dot = e.target.closest?.('.dot-mark')
      if (dot) this.show(Number(dot.dataset.group))
    }
    const close = () => this.show(null)
    this.dots.addEventListener('pointerover', open)
    this.dots.addEventListener('focusin', open)
    this.dots.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') close() })
    this.dots.addEventListener('focusout', close)
    this.dots.addEventListener('keydown', e => { if (e.key === 'Escape') close() })
    this.dots.addEventListener('click', e => {
      const group = this.groups[e.target.closest('.dot-mark')?.dataset.group]
      if (!group || group.length < 2) return
      if (e.pointerType === 'touch' && performance.now() - this.openedAt < 500) return
      const from = group[0].t
      const span = group.at(-1).t - from
      close()
      chart.move(from - Math.max(span * .5, 15000), from + span + Math.max(span * .5, 15000))
    })
  }

  set(trades, stakes) {
    this.trades = trades
    this.stakes = stakes
    this.signature = null
  }

  toggle(on) {
    this.on = on
    this.show(null)
    this.chart.draw()
  }

  show(index) {
    if (index === this.opened) return
    this.opened = index
    this.openedAt = performance.now()
    const group = index === null ? null : this.groups[index]
    this.tale.classList.toggle('show', Boolean(group))
    if (!group) return
    const rows = group.slice(-5).reverse()
    this.tale.innerHTML = rows.map(trade => `<div>${this.face(trade.who)}<span>${this.line(trade)}<small>${new Date(trade.t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</small></span></div>`).join('')
      + (group.length > 5 ? `<p>+${group.length - 5}</p>` : '')
    this.seat()
  }

  seat() {
    const dot = this.dots.children[this.opened]
    if (!dot) return
    const x = Math.max(8, Math.min(this.width - this.tale.offsetWidth - 8, dot.x - this.tale.offsetWidth / 2))
    const above = dot.y - 26 - this.tale.offsetHeight
    this.tale.style.transform = `translate(${x}px, ${above > 6 ? above : Math.min(dot.y + 26, this.height - this.tale.offsetHeight - 6)}px)`
  }

  place({ X, Y, from, to, right, foot, ready }) {
    this.width = right
    this.height = foot
    const visible = this.on && ready
    this.layer.classList.toggle('show', visible)
    if (!visible) return

    const groups = []
    for (const trade of this.trades) {
      if (trade.t < from || trade.t > to) continue
      const x = X(trade.t)
      if (x > right) continue
      const last = groups.at(-1)
      if (last && x - last.x < NEAR) last.push(trade)
      else groups.push(Object.assign([trade], { x }))
    }
    this.groups = groups
    const stakes = this.stakes.filter(stake => Y(stake.price) > 14 && Y(stake.price) < foot - 14)
    const signature = groups.map(group => group[0].t + group[0].who + group.length).join() + '|' + stakes.map(stake => stake.who + stake.q + stake.price).join()
    if (signature !== this.signature) {
      this.signature = signature
      this.show(null)
      this.dots.innerHTML = groups.map((group, i) => {
        const kinds = new Set(group.map(trade => RISE[trade.side]))
        const faces = [...new Set(group.map(trade => trade.who).reverse())].slice(0, 2).reverse()
        const kind = kinds.size === 1 ? [...kinds][0] : 0
        return `<button type="button" class="dot-mark ${KIND[kind] ?? 'mixed'}" data-group="${i}" aria-label="${group.length} trades">${faces.map(this.face).join('')}<em>${group.length > 1 ? group.length : ARROW[kind]}</em></button>`
      }).join('')
      this.held.innerHTML = stakes.map(stake =>
        `<div class="stake ${stake.q < 0 ? 'fall' : 'rise'}"><span>${this.face(stake.who)}${stake.label}</span></div>`).join('')
    }

    groups.forEach((group, i) => {
      const dot = this.dots.children[i]
      const x = (group.x + X(group.at(-1).t)) / 2
      const up = RISE[group.at(-1).side] > 0
      const level = Y(group.at(-1).price)
      const y = Math.max(20, Math.min(foot - 20, level + (up ? 34 : -34)))
      dot.x = Math.min(right - 18, Math.max(18, x))
      dot.y = y
      dot.style.transform = `translate(${dot.x}px, ${y}px)`
      dot.style.setProperty('--reach', `${Math.max(0, Math.abs(level - y) - 14)}px`)
      dot.classList.toggle('under', y > level)
    })

    const seats = []
    const row = Math.max(1, Math.floor((right - 12) / CHIP))
    stakes.map((stake, i) => ({ y: Y(stake.price), el: this.held.children[i] })).sort((a, b) => a.y - b.y).forEach(({ y, el }) => {
      const near = seats.filter(seat => Math.abs(seat - y) < 26).length
      seats.push(y)
      el.style.transform = `translateY(${y}px)`
      el.style.width = right + 'px'
      el.firstChild.style.transform = `translate(${8 + (near % row) * CHIP}px, calc(-50% - ${Math.floor(near / row) * 28}px))`
    })
    if (this.opened !== null && this.opened !== undefined) this.seat()
  }
}
