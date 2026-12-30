const POSTS = 200
const COMMENTS = 100
const THREAD = 200
const MEDIA = /^https:\/\/[a-z0-9]+\.public\.blob\.vercel-storage\.com\/(videos|images|banners)\/([a-z0-9]+)-[A-Za-z0-9._-]+$/
const HANDLE = /^[a-z0-9_]{2,20}$/
const COLOR = /^#[0-9a-f]{6}$/
const RINGS = new Set(['none', 'accent', 'gold', 'rainbow', 'glow'])
const BANNERS = new Set(['fade', 'mesh', 'stripes', 'solid', 'waves'])
const FONTS = new Set(['default', 'serif', 'mono', 'rounded', 'wide'])
const LINK = /^https:\/\/[^\s<>"']{3,200}$/

export class GramError extends Error {}

const clean = (text, max, what, fail) => {
  const value = typeof text === 'string' ? text.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim() : ''
  if (value.length > max) fail(`Keep your ${what} under ${max} characters`)
  return value
}

export function media(value, who, kinds, fail) {
  if (value === undefined || value === null || value === '') return null
  const match = typeof value === 'string' ? MEDIA.exec(value) : null
  if (!match || !kinds.includes(match[1]) || match[2] !== who) fail('That upload does not work')
  return value
}

export function announce(state, entry) {
  state.posts ??= []
  state.postId = (state.postId ?? 0) + 1
  state.posts.push({ id: state.postId, ...entry })
  if (state.posts.length > POSTS) state.posts.splice(0, state.posts.length - POSTS)
  return state.postId
}

function slow(state, who, now, fail) {
  const last = state.posts?.findLast(entry => entry.who === who && (entry.kind === 'post' || entry.kind === 'repost'))
  if (last && now - last.t < 3000) fail('Slow down')
}

export function post(state, who, { text, image, video }, now, fail) {
  const caption = clean(text, 400, 'post', fail)
  const clip = media(video, who, ['videos'], fail)
  const legacy = typeof image === 'string' && image.startsWith('data:image/')
  const shot = image && !legacy ? media(image, who, ['images'], fail) : null
  if (!caption && !image && !clip) fail('Write something or add a picture or video')
  slow(state, who, now, fail)
  return announce(state, { t: now, who, kind: 'post', text: caption, image: legacy, ...(shot && { photo: shot }), ...(clip && { video: clip }) })
}

const find = (state, id, fail) => state.posts?.find(entry => entry.id === id) ?? fail('That post is gone')

export function heart(state, who, { id }, fail) {
  const entry = find(state, id, fail)
  entry.hearts ??= []
  const at = entry.hearts.indexOf(who)
  if (at < 0) entry.hearts.push(who)
  else entry.hearts.splice(at, 1)
}

export function repost(state, who, { id, text }, now, fail) {
  const entry = find(state, id, fail)
  const source = entry.kind === 'repost' ? find(state, entry.of, fail) : entry
  const caption = clean(text, 400, 'post', fail)
  if (!caption && state.posts.some(item => item.kind === 'repost' && item.who === who && item.of === source.id && !item.text)) fail('You already reposted that')
  slow(state, who, now, fail)
  source.reposts = (source.reposts ?? 0) + 1
  return announce(state, { t: now, who, kind: 'repost', of: source.id, text: caption })
}

export function comment(state, who, { id, text }, now, fail) {
  const entry = find(state, id, fail)
  const words = clean(text, 300, 'comment', fail)
  if (!words) fail('Write a comment')
  entry.comments ??= []
  const last = entry.comments.findLast(item => item.who === who)
  if (last && now - last.t < 1500) fail('Slow down')
  state.commentId = (state.commentId ?? 0) + 1
  entry.comments.push({ id: state.commentId, t: now, who, text: words })
  if (entry.comments.length > COMMENTS) entry.comments.shift()
}

export function unpost(state, who, { id }, admin, fail) {
  const entry = find(state, id, fail)
  if (entry.who !== who && !admin) fail('That post is not yours')
  state.posts.splice(state.posts.indexOf(entry), 1)
}

export function uncomment(state, who, { id, comment: target }, admin, fail) {
  const entry = find(state, id, fail)
  const at = entry.comments?.findIndex(item => item.id === target) ?? -1
  if (at < 0) fail('That comment is gone')
  if (entry.comments[at].who !== who && entry.who !== who && !admin) fail('That comment is not yours')
  entry.comments.splice(at, 1)
}

export function profile(state, who, { handle, bio, banner, accent, name, pronouns, place, link, ring, style, font }, fail) {
  state.profiles ??= {}
  const current = state.profiles[who] ?? {}
  const next = { ...current }
  if (handle !== undefined) {
    const name = typeof handle === 'string' ? handle.trim().toLowerCase().replace(/^@/, '') : ''
    if (!HANDLE.test(name)) fail('Handles are 2 to 20 letters, numbers or _')
    if (Object.entries(state.profiles).some(([id, item]) => id !== who && item.handle === name)) fail('That handle is taken')
    next.handle = name
  }
  if (bio !== undefined) next.bio = clean(bio, 160, 'bio', fail)
  if (banner) next.banner = media(banner, who, ['banners'], fail)
  if (accent !== undefined) {
    if (typeof accent !== 'string' || !COLOR.test(accent.toLowerCase())) fail('Pick a color')
    next.accent = accent.toLowerCase()
  }
  if (name !== undefined) {
    const shown = clean(name, 24, 'display name', fail)
    if (shown && shown.length < 2) fail('Display names need at least 2 characters')
    next.name = shown
  }
  if (pronouns !== undefined) next.pronouns = clean(pronouns, 20, 'pronouns', fail)
  if (place !== undefined) next.place = clean(place, 40, 'location', fail)
  if (link !== undefined) {
    const url = clean(link, 200, 'link', fail)
    if (url && !LINK.test(url)) fail('Links need to start with https://')
    next.link = url
  }
  if (ring !== undefined) {
    if (!RINGS.has(ring)) fail('Pick a ring')
    next.ring = ring
  }
  if (style !== undefined) {
    if (!BANNERS.has(style)) fail('Pick a banner style')
    next.style = style
  }
  if (font !== undefined) {
    if (!FONTS.has(font)) fail('Pick a font')
    next.font = font
  }
  if (banner === null) delete next.banner
  state.profiles[who] = next
}

export function pin(state, who, { id }, fail) {
  state.profiles ??= {}
  const current = state.profiles[who] ?? {}
  if (id === null) {
    delete current.pinned
  } else {
    const entry = find(state, id, fail)
    if (entry.who !== who) fail('You can only pin your own posts')
    current.pinned = entry.id
  }
  state.profiles[who] = current
}

export const threadKey = (a, b) => [a, b].sort().join('|')

export function dm(state, who, { to, text, image }, now, people, fail) {
  if (!people.includes(to) || to === who) fail('Pick someone to message')
  const words = clean(text, 1000, 'message', fail)
  const shot = media(image, who, ['images'], fail)
  if (!words && !shot) fail('Write a message')
  state.dms ??= {}
  const key = threadKey(who, to)
  const thread = state.dms[key] ??= []
  const last = thread.findLast(item => item.from === who)
  if (last && now - last.t < 700) fail('Slow down')
  state.dmId = (state.dmId ?? 0) + 1
  thread.push({ id: state.dmId, t: now, from: who, text: words, ...(shot && { image: shot }) })
  if (thread.length > THREAD) thread.shift()
  seen(state, who, { with: to }, now)
}

export function seen(state, who, { with: other }, now) {
  state.seen ??= {}
  state.seen[who] ??= {}
  state.seen[who][other] = now
}

export function inbox(state, who) {
  const threads = {}
  for (const [key, thread] of Object.entries(state.dms ?? {})) {
    const [a, b] = key.split('|')
    if (a !== who && b !== who) continue
    const other = a === who ? b : a
    threads[other] = { messages: thread, seen: state.seen?.[who]?.[other] ?? 0 }
  }
  return threads
}
