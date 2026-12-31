const MODES = new Set(['win', 'lose'])

export class RigError extends Error {}

const fail = message => {
  throw new RigError(message)
}

export function forced(state, who) {
  const rule = state.rig?.users?.[who]
  if (rule) {
    if (rule.left !== null && rule.left !== undefined) {
      rule.left -= 1
      if (rule.left <= 0) delete state.rig.users[who]
    }
    return rule.mode
  }
  return state.rig?.all ?? null
}

export function peekRig(state, who) {
  return state.rig?.users?.[who]?.mode ?? state.rig?.all ?? null
}

export function setRig(state, { who, mode, bets }, ids) {
  state.rig ??= { all: null, users: {} }
  state.rig.users ??= {}
  if (mode !== null && !MODES.has(mode)) fail('Pick win, lose or off')
  if (who === 'all') {
    state.rig.all = mode
    return
  }
  if (!ids.includes(who)) fail('Pick a player')
  if (mode === null) {
    delete state.rig.users[who]
    return
  }
  if (bets !== undefined && bets !== null && (!Number.isInteger(bets) || bets < 1 || bets > 1000)) fail('Pick 1 to 1000 bets')
  state.rig.users[who] = { mode, left: bets ?? null }
}
