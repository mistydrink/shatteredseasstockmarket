import test from 'node:test'
import assert from 'node:assert/strict'
import { create, totals } from '../lib/engine.js'
import { comment, dm, heart, inbox, media, post, profile, repost, unpost } from '../lib/gram.js'
import { ask, cancel, settle, stake } from '../lib/predict.js'

const fresh = () => create(['a', 'b', 'c'], 0, 'x')
const fail = message => { throw new Error(message) }
const URL = 'https://abc123.public.blob.vercel-storage.com/videos/a-1-xyz.mp4'

test('posts can carry videos, hearts, comments and reposts', () => {
  const s = fresh()
  const id = post(s, 'a', { text: 'look', video: URL }, 10000, fail)
  assert.equal(s.posts[0].video, URL)
  assert.throws(() => post(s, 'b', { video: URL }, 20000, fail), /upload/)
  assert.throws(() => media('https://evil.com/videos/a-1.mp4', 'a', ['videos'], fail), /upload/)
  heart(s, 'b', { id }, fail)
  heart(s, 'c', { id }, fail)
  heart(s, 'c', { id }, fail)
  assert.deepEqual(s.posts[0].hearts, ['b'])
  comment(s, 'b', { id, text: 'nice' }, 20000, fail)
  assert.equal(s.posts[0].comments[0].text, 'nice')
  const again = repost(s, 'c', { id }, 30000, fail)
  assert.equal(s.posts[0].reposts, 1)
  assert.throws(() => repost(s, 'c', { id: again }, 40000, fail), /already/)
  assert.throws(() => unpost(s, 'b', { id }, false, fail), /not yours/)
  unpost(s, 'a', { id }, false, fail)
  assert.equal(s.posts.length, 1)
})

test('profiles and messages', () => {
  const s = fresh()
  profile(s, 'a', { handle: '@Kah_99', bio: 'harbour boss', accent: '#30d158' }, fail)
  assert.equal(s.profiles.a.handle, 'kah_99')
  assert.throws(() => profile(s, 'b', { handle: 'kah_99' }, fail), /taken/)
  assert.throws(() => profile(s, 'b', { accent: 'red' }, fail), /color/)
  profile(s, 'b', { name: 'Big B', link: 'https://discord.gg/x', ring: 'rainbow', style: 'mesh', font: 'serif', accent: '#AA00FF' }, fail)
  assert.equal(s.profiles.b.accent, '#aa00ff')
  assert.throws(() => profile(s, 'b', { link: 'javascript:alert(1)' }, fail), /https/)
  dm(s, 'a', { to: 'b', text: 'yo' }, 1000, ['a', 'b', 'c'], fail)
  dm(s, 'b', { to: 'a', text: 'hey' }, 3000, ['a', 'b', 'c'], fail)
  assert.equal(inbox(s, 'a').b.messages.length, 2)
  assert.equal(inbox(s, 'c').b, undefined)
  assert.throws(() => dm(s, 'a', { to: 'zzz', text: 'x' }, 5000, ['a', 'b', 'c'], fail), /Pick/)
})

test('predictions split the pot between winners and refund when nobody wins', () => {
  const s = fresh()
  s.house = { cash: 0 }
  ask(s, { question: 'Will Jaco win?', options: ['Yes', 'No'] }, 0)
  stake(s, 'a', { id: 1, option: 0, amount: 300000 }, 1)
  stake(s, 'b', { id: 1, option: 1, amount: 100000 }, 2)
  stake(s, 'c', { id: 1, option: 0, amount: 100000 }, 3)
  assert.throws(() => stake(s, 'a', { id: 1, option: 1, amount: 100 }, 4), /another/)
  settle(s, { id: 1, option: 0 }, 5)
  assert.equal(s.house.cash, 5000)
  assert.equal(s.users.a.cash, 1000000 - 300000 + Math.floor(495000 * 3 / 4))
  assert.equal(s.users.b.cash, 900000)
  assert.equal(s.users.a.cash + s.users.b.cash + s.users.c.cash + s.house.cash, 3000000)
  ask(s, { question: 'Rain?', options: ['Yes', 'No'] }, 10)
  stake(s, 'a', { id: 2, option: 0, amount: 1000 }, 11)
  const before = s.users.a.cash
  cancel(s, { id: 2 }, 12)
  assert.equal(s.users.a.cash, before + 1000)
  assert.ok(totals(s, s.users.a).free > 0)
})
