import { put } from './vendor/blob.js'

const HEART = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.3a4.3 4.3 0 0 1 7.5 2.5C19.5 15.4 12 20 12 20z"/></svg>'
const TALK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 18.5V6.8A2.3 2.3 0 0 1 7.3 4.5h9.4A2.3 2.3 0 0 1 19 6.8v6.4a2.3 2.3 0 0 1-2.3 2.3H9z"/></svg>'
const LOOP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7h9.5a2.5 2.5 0 0 1 2.5 2.5V12M17 17H7.5A2.5 2.5 0 0 1 5 14.5V12M14.5 4.5 17 7l-2.5 2.5M9.5 19.5 7 17l2.5-2.5"/></svg>'
const BIN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/></svg>'
const PICTURE = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 8"/></svg>'
const CLOSE = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5 5 15"/></svg>'
const BACK = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12 4l-6 6 6 6"/></svg>'
const ACCENTS = ['#0a84ff', '#30d158', '#ffd60a', '#ff9f0a', '#ff375f', '#bf5af2', '#64d2ff', '#8e8e93']
const PIN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4h6l-1 5 3 3v2H7v-2l3-3zM12 14v6"/></svg>'
const RINGS = [['None', 'none'], ['Color', 'accent'], ['Gold', 'gold'], ['Rainbow', 'rainbow'], ['Glow', 'glow']]
const STYLES = [['Fade', 'fade'], ['Mesh', 'mesh'], ['Stripes', 'stripes'], ['Waves', 'waves'], ['Solid', 'solid']]
const FONTS = [['Default', 'default'], ['Serif', 'serif'], ['Mono', 'mono'], ['Rounded', 'rounded'], ['Wide', 'wide']]

const when = t => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

export async function upload(api, kind, file, progress) {
  const { clientToken, pathname } = await api('upload', { kind, type: file.type, size: file.size })
  const blob = await put(pathname, file, { access: 'public', token: clientToken, contentType: file.type, multipart: file.size > 8 * 1024 * 1024, onUploadProgress: progress && (e => progress(e.percentage)) })
  return blob.url
}

export class Gram {
  constructor(root, ctx) {
    this.root = root
    this.ctx = ctx
    this.view = { tab: 'feed' }
    this.open = new Set()
    this.media = null
    this.images = new Map()
    root.innerHTML = `
      <div class="gram-tabs segments" id="gramTabs"></div>
      <section id="gramFeedView">
        <form class="compose" id="compose">
          <div class="compose-row"><span id="composeFace"></span><textarea id="caption" maxlength="400" rows="2" aria-label="Post"></textarea></div>
          <div class="preview" id="previewBox" hidden><div id="previewMedia"></div><button type="button" class="x" id="unattach" aria-label="Remove">${CLOSE}</button></div>
          <div class="compose-bar"><input type="file" id="shot" accept="image/*,video/mp4,video/webm,video/quicktime" hidden><button type="button" class="attach" id="attach" aria-label="Add a photo or video">${PICTURE}</button><button class="primary" type="submit" id="postGo">Post</button></div>
        </form>
        <div class="feed" id="gramFeed"></div>
      </section>
      <section id="gramProfile" hidden></section>
      <section id="gramDms" class="dms" hidden>
        <div class="threads" id="threads"></div>
        <div class="thread" id="thread"></div>
      </section>`
    this.bind()
  }

  $(id) {
    return this.root.querySelector('#' + id)
  }

  data() {
    return this.ctx.data()
  }

  profileOf(id) {
    const profile = this.data().profiles?.[id] ?? {}
    return { handle: profile.handle ?? id, bio: profile.bio ?? '', banner: profile.banner ?? null, accent: profile.accent ?? '#0a84ff', name: profile.name || this.ctx.nameOf(id), pronouns: profile.pronouns ?? '', place: profile.place ?? '', link: profile.link ?? '', ring: profile.ring ?? 'none', style: profile.style ?? 'fade', font: profile.font ?? 'default', pinned: profile.pinned ?? null }
  }

  face(id) {
    const profile = this.profileOf(id)
    return `<span class="ring ring-${profile.ring}" style="--accent:${profile.accent}">${this.ctx.faceOf(id)}</span>`
  }

  unread() {
    const inbox = this.data().inbox ?? {}
    return Object.values(inbox).reduce((sum, item) => sum + item.messages.filter(m => m.from !== this.data().me.id && m.t > item.seen).length, 0)
  }

  bind() {
    const { api, send, say } = this.ctx
    this.$('attach').addEventListener('click', () => this.$('shot').click())
    this.$('shot').addEventListener('change', async e => {
      const [file] = e.target.files
      e.target.value = ''
      if (!file) return
      if (file.type.startsWith('video/')) {
        if (file.size > 60 * 1024 * 1024) return say('Videos can be up to 60 MB', true)
        this.media = { kind: 'video', file, url: URL.createObjectURL(file) }
        this.$('previewMedia').innerHTML = `<video src="${this.media.url}" muted playsinline loop autoplay></video>`
      } else {
        try {
          const data = await this.ctx.photo(file)
          const blob = await (await fetch(data)).blob()
          this.media = { kind: 'image', file: new File([blob], 'photo.jpg', { type: 'image/jpeg' }), url: data }
        } catch {
          return say('That picture does not work', true)
        }
        this.$('previewMedia').innerHTML = `<img src="${this.media.url}" alt="">`
      }
      this.$('previewBox').hidden = false
    })
    this.$('unattach').addEventListener('click', () => this.clearMedia())
    this.$('compose').addEventListener('submit', async e => {
      e.preventDefault()
      const text = this.$('caption').value.trim()
      if (!text && !this.media) return say('Write something or add a picture or video', true)
      const button = this.$('postGo')
      const body = { text }
      if (this.media) {
        button.disabled = true
        try {
          const url = await upload(api, this.media.kind === 'video' ? 'videos' : 'images', this.media.file, p => { button.textContent = `${Math.round(p)}%` })
          body[this.media.kind] = url
        } catch (error) {
          button.disabled = false
          button.textContent = 'Post'
          return say(error.message || 'Upload failed', true)
        }
        button.textContent = 'Post'
        button.disabled = false
      }
      if (await send(button, 'post', body, 'Posted')) {
        this.$('caption').value = ''
        this.clearMedia()
      }
    })
    this.root.addEventListener('click', e => this.click(e))
    this.root.addEventListener('submit', e => this.submit(e))
  }

  clearMedia() {
    if (this.media?.kind === 'video') URL.revokeObjectURL(this.media.url)
    this.media = null
    this.$('previewMedia').innerHTML = ''
    this.$('previewBox').hidden = true
  }

  go(view) {
    this.view = view
    this.render()
    this.root.closest('.page')?.scrollTo?.({ top: 0 })
  }

  async click(e) {
    const { send } = this.ctx
    const el = e.target.closest('[data-g]')
    if (!el) return
    const [what, arg] = el.dataset.g.split(':')
    const id = Number(arg)
    if (what === 'tab') return this.go({ tab: arg })
    if (what === 'who') return this.go({ tab: 'profile', id: arg })
    if (what === 'heart') return send(el, 'heart', { id })
    if (what === 'repost') return send(el, 'repost', { id }, 'Reposted')
    if (what === 'talk') {
      if (this.open.has(id)) this.open.delete(id)
      else this.open.add(id)
      return this.render()
    }
    if (what === 'unpost') return send(el, 'unpost', { id }, 'Deleted')
    if (what === 'pin') return send(el, 'pin', { id }, 'Pinned to your profile')
    if (what === 'unpin') return send(el, 'pin', { id: null }, 'Unpinned')
    if (what === 'choice') {
      const [field, value] = arg.split('=')
      for (const option of this.root.querySelectorAll(`[data-g^="choice:${field}="]`)) option.setAttribute('aria-pressed', option === el)
      this.root.querySelector(`#edit_${field}`).value = value
      return this.preview()
    }
    if (what === 'face') return this.root.querySelector('#faceFile').click()
    if (what === 'unbanner') {
      this.view = { ...this.view, dropBanner: true }
      el.closest('.banner-pick').querySelector('small').textContent = 'Removed'
      return this.preview()
    }
    if (what === 'uncomment') {
      const [post, comment] = arg.split('.').map(Number)
      return send(el, 'uncomment', { id: post, comment })
    }
    if (what === 'message') return this.go({ tab: 'dms', id: arg })
    if (what === 'thread') return this.go({ tab: 'dms', id: arg })
    if (what === 'edit') {
      this.view = { ...this.view, editing: true }
      return this.render()
    }
    if (what === 'cancelEdit') {
      this.view = { ...this.view, editing: false }
      return this.render()
    }
    if (what === 'accent') {
      for (const swatch of this.root.querySelectorAll('[data-g^="accent:"]')) swatch.setAttribute('aria-pressed', swatch === el)
      this.root.querySelector('#editAccent').value = arg
      return this.preview()
    }
    if (what === 'banner') return this.root.querySelector('#bannerFile').click()
    if (what === 'dmPhoto') return this.root.querySelector('#dmFile').click()
  }

  async submit(e) {
    const { send, api, say } = this.ctx
    const form = e.target
    if (form.id === 'compose') return
    e.preventDefault()
    if (form.dataset.comment) {
      const input = form.querySelector('input')
      if (await send(form.querySelector('button'), 'comment', { id: Number(form.dataset.comment), text: input.value })) input.value = ''
    }
    if (form.id === 'editProfile') {
      const value = id => form.querySelector('#' + id).value
      const body = { handle: value('editHandle'), bio: value('editBio'), accent: value('editAccent'), name: value('editName'), pronouns: value('editPronouns'), place: value('editPlace'), link: value('editLink'), ring: value('edit_ring'), style: value('edit_style'), font: value('edit_font') }
      if (this.view.dropBanner) body.banner = null
      const face = form.querySelector('#faceFile').files[0]
      if (face) {
        try {
          const ok = await send(form.querySelector('button[type=submit]'), 'picture', { picture: await this.ctx.shrink(face) })
          if (!ok) return
        } catch {
          return say('That picture does not work', true)
        }
      }
      const file = form.querySelector('#bannerFile').files[0]
      const button = form.querySelector('button[type=submit]')
      if (file) {
        try {
          body.banner = await upload(api, 'banners', file)
        } catch (error) {
          return say(error.message || 'Upload failed', true)
        }
      }
      if (await send(button, 'profile', body, 'Profile saved')) {
        this.view = { ...this.view, editing: false, dropBanner: false }
        this.render()
      }
    }
    if (form.id === 'dmForm') {
      const input = form.querySelector('#dmText')
      const file = form.querySelector('#dmFile').files[0]
      const body = { to: this.view.id, text: input.value }
      if (file) {
        try {
          const data = await this.ctx.photo(file)
          const blob = await (await fetch(data)).blob()
          body.image = await upload(api, 'images', new File([blob], 'photo.jpg', { type: 'image/jpeg' }))
        } catch (error) {
          return say(error.message || 'Upload failed', true)
        }
      }
      if (await send(form.querySelector('button[type=submit]'), 'dm', body)) {
        input.value = ''
        form.querySelector('#dmFile').value = ''
      }
    }
  }

  who(id, extra = '') {
    const { esc } = this.ctx
    const profile = this.profileOf(id)
    return `<button type="button" class="who-link" data-g="who:${id}">${this.face(id)}<span><b class="font-${profile.font}">${esc(profile.name)}</b><small>@${esc(profile.handle)}${extra}</small></span></button>`
  }

  photo(entry) {
    if (entry.photo) return `<div class="shot"><img src="${entry.photo}" alt="" loading="lazy"></div>`
    if (entry.image) return `<div class="shot"><img data-img="${entry.id}" alt=""></div>`
    return ''
  }

  body(entry) {
    const { esc, cash, price, amount, ticker, games, done, kind } = this.ctx
    const stock = entry.stock ? this.data().stocks.find(item => item.id === entry.stock) : null
    if (entry.kind === 'win') return `<div class="gram-win"><b>${(entry.mult / 10000).toFixed(2)}×</b><span>Won ${cash(entry.pay)} on ${games[entry.game]}</span></div>`
    if (entry.kind === 'loan') return `<div class="gram-trade"><b>Loan</b><span>Lent ${cash(entry.amount)} to ${esc(this.ctx.nameOf(entry.other))} at ${entry.rate / 100}%, due ${when(entry.due)}</span></div>`
    if (entry.kind === 'deal') return `<div class="gram-trade fall"><b>${ticker(stock)}</b><span>Sold ${amount(entry.qty)} to ${esc(this.ctx.nameOf(entry.other))} for ${cash(entry.total)}</span></div>`
    if (entry.kind === 'news') {
      const up = entry.to >= entry.from
      return `<div class="gram-news"><span class="tag">${ticker(stock)}</span><p>${esc(entry.text)}</p><b class="${up ? 'up' : 'down'}">${price(entry.from)} → ${price(entry.to)}</b></div>`
    }
    if (entry.kind === 'market' || entry.kind === 'settled') return `<div class="gram-news"><span class="tag">Prediction</span><p>${esc(entry.text)}</p>${entry.answer ? `<b class="up">${esc(entry.answer)}</b>` : ''}</div>`
    if (entry.kind === 'rank') return `<div class="gram-rank"><b>#${entry.rank}</b><span>${esc(entry.board)}<strong>${cash(entry.value)}</strong></span></div>`
    if (entry.kind === 'trade' || entry.kind === 'thesis') return `<div class="gram-trade ${kind[entry.side] ?? ''}"><b>${ticker(stock)}</b><span>${done[entry.side]} ${amount(entry.qty)} at ${price(entry.price)} · ${cash(entry.qty * entry.price)}</span></div>${entry.text ? `<p class="caption thesis">${esc(entry.text)}</p>` : ''}`
    if (entry.kind === 'flex') return `${entry.video ? `<div class="shot"><video src="${entry.video}" controls playsinline preload="metadata"></video></div>` : ''}${entry.text ? `<p class="caption">${esc(entry.text)}</p>` : ''}`
    return `${this.photo(entry)}${entry.video ? `<div class="shot"><video src="${entry.video}" controls playsinline preload="metadata"></video></div>` : ''}${entry.text ? `<p class="caption">${esc(entry.text)}</p>` : ''}`
  }

  foot(entry, source) {
    const { esc, faceOf, nameOf } = this.ctx
    const me = this.data().me
    const target = source ?? entry
    const hearts = target.hearts ?? []
    const comments = target.comments ?? []
    const mine = entry.who === me.id || me.role === 'admin'
    const pinned = this.profileOf(me.id).pinned === entry.id
    const open = this.open.has(target.id)
    const bar = `<div class="post-bar"><button type="button" class="act ${hearts.includes(me.id) ? 'on' : ''}" data-g="heart:${target.id}" aria-label="Heart">${HEART}<span>${hearts.length || ''}</span></button><button type="button" class="act ${open ? 'on talk' : ''}" data-g="talk:${target.id}" aria-label="Comments">${TALK}<span>${comments.length || ''}</span></button><button type="button" class="act" data-g="repost:${target.id}" aria-label="Repost">${LOOP}<span>${target.reposts || ''}</span></button>${entry.who === me.id ? `<button type="button" class="act end ${pinned ? 'on pinned' : ''}" data-g="${pinned ? 'unpin' : 'pin'}:${entry.id}" aria-label="${pinned ? 'Unpin' : 'Pin to profile'}">${PIN}</button>` : ''}${mine ? `<button type="button" class="act ${entry.who === me.id ? '' : 'end'}" data-g="unpost:${entry.id}" aria-label="Delete">${BIN}</button>` : ''}</div>`
    if (!open) return bar
    const list = comments.map(c => `<div class="comment">${faceOf(c.who)}<div><b data-g="who:${c.who}">${esc(nameOf(c.who))}</b><p>${esc(c.text)}</p><small>${when(c.t)}</small></div>${c.who === me.id || target.who === me.id || me.role === 'admin' ? `<button type="button" class="x" data-g="uncomment:${target.id}.${c.id}" aria-label="Delete comment">${CLOSE}</button>` : ''}</div>`).join('')
    return `${bar}<div class="comments">${list}<form class="comment-form" data-comment="${target.id}"><input maxlength="300" autocomplete="off" aria-label="Comment" data-keep="c${target.id}"><button type="submit" class="pill go">Send</button></form></div>`
  }

  list(container, entries) {
    const posts = this.data().posts
    const keys = new Set()
    let before = null
    for (const entry of entries) {
      const key = String(entry.id)
      keys.add(key)
      let el = container.querySelector(`:scope > [data-key="${key}"]`)
      if (!el) {
        el = document.createElement('article')
        el.className = 'post'
        el.dataset.key = key
        el.innerHTML = '<header></header><div class="post-main"></div><div class="post-foot"></div>'
      }
      const expected = before ? before.nextSibling : container.firstChild
      if (el !== expected) container.insertBefore(el, expected)
      before = el
      const source = entry.kind === 'repost' ? posts.find(item => item.id === entry.of) : null
      const label = entry.kind === 'repost' ? ' · reposted' : ''
      this.ctx.html(el.children[0], `${this.who(entry.who, label)}<small class="when">${when(entry.t)}</small>`)
      const main = entry.kind === 'repost'
        ? `${entry.text ? `<p class="caption">${this.ctx.esc(entry.text)}</p>` : ''}${source ? `<div class="quoted"><header>${this.who(source.who)}<small class="when">${when(source.t)}</small></header>${this.body(source)}</div>` : '<p class="gone">This post was deleted</p>'}`
        : this.body(entry)
      this.ctx.html(el.children[1], main)
      this.keep(el.children[2], () => this.ctx.html(el.children[2], this.foot(entry, source)))
    }
    for (const el of [...container.children]) if (!keys.has(el.dataset.key)) el.remove()
    if (!entries.length) this.ctx.html(container, '<div class="empty">No posts yet</div>')
    else container.querySelector(':scope > .empty')?.remove()
    this.legacy(container)
  }

  keep(scope, fn) {
    const active = document.activeElement
    const saved = [...scope.querySelectorAll('[data-keep]')].map(input => [input.dataset.keep, input.value, input === active, input.selectionStart])
    fn()
    for (const [key, value, focused, at] of saved) {
      const input = scope.querySelector(`[data-keep="${key}"]`)
      if (!input) continue
      input.value = value
      if (focused) {
        input.focus()
        input.setSelectionRange(at, at)
      }
    }
  }

  legacy(container) {
    for (const img of container.querySelectorAll('img[data-img]')) {
      const id = img.dataset.img
      if (this.images.has(id)) {
        const url = this.images.get(id)
        if (url && img.src !== url) img.src = url
        continue
      }
      this.images.set(id, null)
      this.ctx.api(`image?id=${id}`).then(async ({ data: source }) => {
        this.images.set(id, URL.createObjectURL(await (await fetch(source)).blob()))
        for (const el of this.root.querySelectorAll(`img[data-img="${id}"]`)) el.src = this.images.get(id)
      }, () => setTimeout(() => this.images.delete(id), 3000))
    }
  }

  tabs() {
    const { segments } = this.ctx
    const unread = this.unread()
    const tab = this.view.tab === 'profile' && this.view.id === this.data().me.id ? 'me' : this.view.tab
    segments(this.$('gramTabs'), [['Feed', 'feed'], [unread ? `Messages <i class="count">${unread}</i>` : 'Messages', 'dms'], ['Profile', 'me']], tab, key => this.go(key === 'me' ? { tab: 'profile', id: this.data().me.id } : { tab: key }))
  }

  render() {
    if (!this.data()) return
    this.tabs()
    const view = this.view
    this.$('gramFeedView').hidden = view.tab !== 'feed'
    this.$('gramProfile').hidden = view.tab !== 'profile'
    this.$('gramDms').hidden = view.tab !== 'dms'
    if (view.tab === 'feed') {
      this.ctx.html(this.$('composeFace'), this.ctx.faceOf(this.data().me.id))
      this.list(this.$('gramFeed'), [...this.data().posts].reverse())
    }
    if (view.tab === 'profile') this.renderProfile()
    if (view.tab === 'dms') this.renderDms()
  }

  renderProfile() {
    const { esc, faceOf, nameOf, cash } = this.ctx
    const data = this.data()
    const id = this.view.id
    const box = this.$('gramProfile')
    const profile = this.profileOf(id)
    const self = id === data.me.id
    const player = data.players.find(item => item.id === id)
    const posts = data.posts.filter(entry => entry.who === id)
    const hearts = posts.reduce((sum, entry) => sum + (entry.hearts?.length ?? 0), 0)
    if (!box.querySelector('.profile-head')) box.innerHTML = '<div class="profile-head"></div><div class="feed" id="profileFeed"></div>'
    const head = box.querySelector('.profile-head')
    const pick = (field, list, current) => `<div class="choices" role="group">${list.map(([label, key]) => `<button type="button" class="choice" data-g="choice:${field}=${key}" aria-pressed="${key === current}">${label}</button>`).join('')}</div><input type="hidden" id="edit_${field}" value="${current}">`
    if (this.view.editing) {
      if (!head.querySelector('#editProfile')) {
        head.innerHTML = `<div class="banner style-${profile.style}" id="editBanner" style="--accent:${profile.accent}">${profile.banner ? `<img src="${profile.banner}" alt="">` : ''}</div>
        <div class="profile-row"><span id="editFace">${this.face(id)}</span></div>
        <form id="editProfile" class="edit-profile">
          <div class="pair"><div><label for="editName">Display name</label><input id="editName" maxlength="24" autocomplete="off" value="${esc(data.profiles?.[id]?.name ?? '')}"></div><div><label for="editHandle">Handle</label><input id="editHandle" maxlength="20" autocomplete="off" value="${esc(profile.handle)}"></div></div>
          <label>Picture</label><div class="banner-pick"><button type="button" class="plain" data-g="face">Choose picture</button><input type="file" id="faceFile" accept="image/*" hidden><small></small></div>
          <label for="editBio">Bio</label><textarea id="editBio" maxlength="160" rows="3">${esc(profile.bio)}</textarea>
          <div class="pair"><div><label for="editPronouns">Pronouns</label><input id="editPronouns" maxlength="20" autocomplete="off" value="${esc(profile.pronouns)}"></div><div><label for="editPlace">Location</label><input id="editPlace" maxlength="40" autocomplete="off" value="${esc(profile.place)}"></div></div>
          <label for="editLink">Link</label><input id="editLink" maxlength="200" autocomplete="off" inputmode="url" value="${esc(profile.link)}">
          <label>Color</label><div class="swatches">${ACCENTS.map(color => `<button type="button" class="swatch" style="--c:${color}" data-g="accent:${color}" aria-pressed="${color === profile.accent}" aria-label="${color}"></button>`).join('')}<label class="swatch custom" style="--c:${profile.accent}"><input type="color" id="editColor" value="${profile.accent}" aria-label="Custom color"></label></div><input type="hidden" id="editAccent" value="${profile.accent}">
          <label>Picture ring</label>${pick('ring', RINGS, profile.ring)}
          <label>Banner</label>${pick('style', STYLES, profile.style)}
          <div class="banner-pick"><button type="button" class="plain" data-g="banner">Upload banner</button>${profile.banner ? '<button type="button" class="plain" data-g="unbanner">Remove banner</button>' : ''}<input type="file" id="bannerFile" accept="image/jpeg,image/png,image/webp" hidden><small></small></div>
          <label>Name font</label>${pick('font', FONTS, profile.font)}
          <div class="pair"><button type="button" class="plain" data-g="cancelEdit">Cancel</button><button type="submit" class="primary">Save</button></div>
        </form>`
        const form = head.querySelector('#editProfile')
        form.querySelector('#editColor').addEventListener('input', e => {
          form.querySelector('#editAccent').value = e.target.value
          e.target.parentElement.style.setProperty('--c', e.target.value)
          for (const swatch of form.querySelectorAll('[data-g^="accent:"]')) swatch.setAttribute('aria-pressed', 'false')
          this.preview()
        })
        for (const [input, label] of [['faceFile', 'picture'], ['bannerFile', 'banner']]) {
          form.querySelector('#' + input).addEventListener('change', e => {
            const file = e.target.files[0]
            e.target.parentElement.querySelector('small').textContent = file ? file.name : ''
            if (!file) return
            const url = URL.createObjectURL(file)
            if (label === 'banner') {
              this.view = { ...this.view, dropBanner: false }
              head.querySelector('#editBanner').innerHTML = `<img src="${url}" alt="">`
            } else head.querySelector('#editFace .face').innerHTML = `<img src="${url}" alt="">`
          })
        }
      }
    } else {
      const link = profile.link ? `<a href="${esc(profile.link)}" target="_blank" rel="noopener noreferrer">${esc(profile.link.replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, ''))}</a>` : ''
      const facts = [profile.pronouns && esc(profile.pronouns), profile.place && esc(profile.place), link].filter(Boolean).map(item => `<span>${item}</span>`).join('')
      this.ctx.html(head, `<div class="banner style-${profile.style}" style="--accent:${profile.accent}">${profile.banner ? `<img src="${profile.banner}" alt="">` : ''}</div>
        <div class="profile-row">${this.face(id)}<div class="profile-actions">${self ? '<button type="button" class="plain" data-g="edit">Edit profile</button>' : `<button type="button" class="plain" data-g="message:${id}">Message</button>`}</div></div>
        <h2 class="font-${profile.font}">${esc(profile.name)}</h2><p class="handle">@${esc(profile.handle)}</p>${profile.bio ? `<p class="bio">${esc(profile.bio)}</p>` : ''}${facts ? `<p class="facts">${facts}</p>` : ''}
        <dl class="profile-stats" style="--accent:${profile.accent}"><div><dt>Posts</dt><dd>${posts.length}</dd></div><div><dt>Hearts</dt><dd>${hearts}</dd></div>${player ? `<div><dt>Worth</dt><dd>${cash(player.equity)}</dd></div>` : ''}</dl>`)
    }
    box.style.setProperty('--accent', profile.accent)
    const top = posts.find(entry => entry.id === profile.pinned)
    this.list(box.querySelector('#profileFeed'), top ? [top, ...[...posts].reverse().filter(entry => entry !== top)] : [...posts].reverse())
    for (const article of box.querySelectorAll('#profileFeed > article')) article.classList.toggle('is-pinned', Boolean(top) && article.dataset.key === String(top.id))
  }

  preview() {
    const head = this.$('gramProfile').querySelector('.profile-head')
    const form = head?.querySelector('#editProfile')
    if (!form) return
    const accent = form.querySelector('#editAccent').value
    const banner = head.querySelector('#editBanner')
    banner.className = `banner style-${form.querySelector('#edit_style').value}`
    banner.style.setProperty('--accent', accent)
    if (this.view.dropBanner) banner.innerHTML = ''
    const ring = head.querySelector('#editFace .ring')
    ring.className = `ring ring-${form.querySelector('#edit_ring').value}`
    ring.style.setProperty('--accent', accent)
  }

  renderDms() {
    const { esc, faceOf, nameOf, api } = this.ctx
    const data = this.data()
    const me = data.me.id
    const inbox = data.inbox ?? {}
    const people = data.players.filter(player => player.id !== me)
    const order = people.map(player => ({ id: player.id, item: inbox[player.id] })).sort((a, b) => (b.item?.messages.at(-1)?.t ?? 0) - (a.item?.messages.at(-1)?.t ?? 0))
    this.ctx.html(this.$('threads'), order.map(({ id, item }) => {
      const last = item?.messages.at(-1)
      const unread = item ? item.messages.filter(m => m.from !== me && m.t > item.seen).length : 0
      return `<button type="button" class="thread-pick" data-g="thread:${id}" aria-pressed="${this.view.id === id}">${faceOf(id)}<span><b>${esc(nameOf(id))}</b><small>${last ? esc(last.text || 'Photo') : '@' + esc(this.profileOf(id).handle)}</small></span>${unread ? `<i class="count">${unread}</i>` : ''}</button>`
    }).join(''))
    const box = this.$('thread')
    this.$('gramDms').classList.toggle('reading', Boolean(this.view.id))
    if (!this.view.id) return this.ctx.html(box, '<div class="empty">Pick someone to message</div>')
    const other = this.view.id
    const item = inbox[other]
    const messages = item?.messages ?? []
    if (box.dataset.with !== other) {
      box.dataset.with = other
      box.dataset.last = ''
      box.innerHTML = `<header><button type="button" class="back" data-g="tab:dms" aria-label="Back">${BACK}</button>${this.who(other)}</header><div class="messages" id="dmList"></div><form id="dmForm" class="say"><button type="button" class="attach" data-g="dmPhoto" aria-label="Add a photo">${PICTURE}</button><input type="file" id="dmFile" accept="image/*" hidden><input id="dmText" maxlength="1000" autocomplete="off" aria-label="Message"><button type="submit">Send</button></form>`
    }
    const listEl = box.querySelector('#dmList')
    const near = listEl.scrollHeight - listEl.scrollTop - listEl.clientHeight < 60
    this.ctx.html(listEl, messages.map(m => `<div class="dm ${m.from === me ? 'mine' : ''}">${m.image ? `<img src="${m.image}" alt="" loading="lazy">` : ''}${m.text ? `<p>${esc(m.text)}</p>` : ''}<small>${when(m.t)}</small></div>`).join('') || '<div class="empty">No messages yet</div>')
    if (near || !listEl.dataset.scrolled) {
      listEl.scrollTop = listEl.scrollHeight
      listEl.dataset.scrolled = '1'
    }
    const newest = messages.findLast(m => m.from !== me)
    if (newest && newest.t > (item?.seen ?? 0) && this.seenAt !== newest.t) {
      this.seenAt = newest.t
      api('seen', { with: other }).then(result => this.ctx.apply(result), () => {})
    }
  }
}
