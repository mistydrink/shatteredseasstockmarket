const POSTS = 120

export class GramError extends Error {}

export function announce(state, entry) {
  state.posts ??= []
  state.postId = (state.postId ?? 0) + 1
  state.posts.push({ id: state.postId, ...entry })
  if (state.posts.length > POSTS) state.posts.splice(0, state.posts.length - POSTS)
  return state.postId
}

export function post(state, who, { text, image }, now, fail) {
  const caption = typeof text === 'string' ? text.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim() : ''
  if (caption.length > 400) fail('Keep your post under 400 characters')
  if (!caption && !image) fail('Write something or add a picture')
  const last = state.posts?.findLast(entry => entry.who === who && entry.kind === 'post')
  if (last && now - last.t < 3000) fail('Slow down')
  return announce(state, { t: now, who, kind: 'post', text: caption, image: Boolean(image) })
}
