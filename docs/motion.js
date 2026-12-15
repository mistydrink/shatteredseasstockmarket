const still = matchMedia('(prefers-reduced-motion: reduce)')
const spring = 'cubic-bezier(.32, .72, 0, 1)'

export const calm = () => still.matches

const digits = `<span>${[...'0123456789'].map(n => `<i>${n}</i>`).join('')}</span>`

export function roll(el, text) {
  if (el.dataset.text === text) return
  const past = [...(el.dataset.text ?? '')].reverse()
  el.dataset.text = text
  el.setAttribute('aria-label', text)
  el.setAttribute('role', 'img')
  const shape = text.replace(/\d/g, '0')
  if (el.dataset.shape !== shape) {
    el.dataset.shape = shape
    const chars = [...text].reverse()
    el.innerHTML = chars.map((char, i) => /\d/.test(char)
      ? `<span class="digit" style="--n:${/\d/.test(past[i] ?? '') ? past[i] : 0}">${digits}</span>`
      : `<span>${char}</span>`).reverse().join('')
    void el.offsetWidth
  }
  const wanted = text.match(/\d/g) ?? []
  el.querySelectorAll('.digit').forEach((digit, i) => digit.style.setProperty('--n', wanted[i]))
}

const watched = new WeakSet()
const resized = new ResizeObserver(entries => entries.forEach(entry => slide(entry.target)))

export function slide(el) {
  const active = el.querySelector('[aria-pressed=true], [aria-current]')
  if (!watched.has(el)) {
    watched.add(el)
    resized.observe(el)
  }
  if (!active || !active.offsetWidth) return el.classList.remove('slides')
  el.style.setProperty('--x', active.offsetLeft + 'px')
  el.style.setProperty('--w', active.offsetWidth + 'px')
  if (!el.classList.contains('slides')) requestAnimationFrame(() => el.classList.add('slides'))
}

export function reorder(el, key, change) {
  const before = new Map([...el.children].map(child => [child.dataset[key], child.getBoundingClientRect()]))
  change()
  if (calm()) return
  for (const child of el.children) {
    const old = before.get(child.dataset[key])
    const box = child.getBoundingClientRect()
    if (!old?.width || !box.width) continue
    const x = old.left - box.left
    const y = old.top - box.top
    if (x || y) child.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], { duration: 650, easing: spring })
  }
}

export function enter(el) {
  el.classList.remove('enter')
  void el.offsetWidth
  el.classList.add('enter')
  clearTimeout(el.entering)
  el.entering = setTimeout(() => el.classList.remove('enter'), 1300)
}

export function pop(el) {
  if (!calm()) el.animate([{ transform: 'scale(.96)' }, { transform: 'scale(1.025)', offset: .45 }, { transform: 'none' }], { duration: 420, easing: 'ease-out' })
}

export function shake(el) {
  if (!calm()) el.animate([0, -9, 8, -6, 4, 0].map(x => ({ transform: `translateX(${x}px)` })), { duration: 380, easing: 'ease-out' })
}

function scatter(kind, count, path) {
  if (calm()) return
  for (let i = 0; i < count; i++) {
    const piece = document.createElement('span')
    piece.className = 'piece ' + kind
    document.body.append(piece)
    const { frames, options } = path(i)
    piece.animate(frames, { fill: 'both', ...options }).finished.finally(() => piece.remove())
  }
}

export function coins(start, to) {
  scatter('coin', 14, i => {
    const x = start.left + start.width * (.2 + Math.random() * .6)
    const y = start.top + start.height / 2
    const bend = Math.min(x, to.x) - 40 - Math.random() * 120
    return {
      frames: [
        { transform: `translate(${x}px, ${y}px) scale(.3)`, opacity: 0 },
        { transform: `translate(${x}px, ${y - 46}px) scale(1) rotateY(180deg)`, opacity: 1, offset: .22 },
        { transform: `translate(${(x + bend) / 2}px, ${(y + to.y) / 2 - 70}px) scale(1) rotateY(540deg)`, opacity: 1, offset: .6 },
        { transform: `translate(${to.x}px, ${to.y}px) scale(.35) rotateY(900deg)`, opacity: 0 }
      ],
      options: { duration: 850, delay: i * 38, easing: 'cubic-bezier(.45, 0, .3, 1)' }
    }
  })
}

export function shares() {
  scatter('share', Math.min(46, Math.round(innerWidth / 24)), () => {
    const x = Math.random() * innerWidth
    const drift = (Math.random() - .5) * 220
    const spin = (Math.random() - .5) * 900
    return {
      frames: [
        { transform: `translate(${x}px, -60px) rotate(0) rotateX(0)`, opacity: 1 },
        { transform: `translate(${x + drift}px, ${innerHeight * .8}px) rotate(${spin * .8}deg) rotateX(${spin}deg)`, opacity: 1, offset: .8 },
        { transform: `translate(${x + drift * 1.2}px, ${innerHeight + 60}px) rotate(${spin}deg) rotateX(${spin * 1.3}deg)`, opacity: 0 }
      ],
      options: { duration: 1700 + Math.random() * 1300, delay: Math.random() * 500, easing: 'cubic-bezier(.3, .1, .7, 1)' }
    }
  })
}
