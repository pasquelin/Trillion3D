import type { ParticlePool } from '../../../../../sdk-core/src/modules/particles/particles.ts'

/** True while one of `pools` moves: the image changes, and is not held. */
export function anyMoving(pools?: readonly ParticlePool[]) {
  for (let at = 0; pools && at < pools.length; at++) if (pools[at].moving) return true
  return false
}

/**
 * Each pool's GPU state: `of` makes a pool's state the first time it moves, `drop` gives one back,
 * `keep` gives back, once per image, the state of every pool the world let go of, and `dispose` all
 * of them. Nothing is allocated while the world's pools stay the same.
 */
export function createPoolStates<State>(
  make: (pool: ParticlePool) => State,
  free: (state: State) => void,
) {
  const made = new Map<ParticlePool, State>()
  const release = (kept: readonly ParticlePool[]) => {
    for (const [pool, state] of made)
      if (!kept.includes(pool)) {
        free(state)
        made.delete(pool)
      }
  }
  return {
    of(pool: ParticlePool) {
      let state = made.get(pool)
      if (!state) made.set(pool, (state = make(pool)))
      return state
    },
    /** A pool's state if it was made: a pool that never moved has none, and nothing to draw. */
    peek: (pool: ParticlePool) => made.get(pool),
    /** Gives `pool`'s state back where it has one: its next move makes another. */
    drop(pool: ParticlePool) {
      const state = made.get(pool)
      if (!state) return
      free(state)
      made.delete(pool)
    },
    /** Frees the state of every pool not among `pools`, the world's on this image. */
    keep(pools: readonly ParticlePool[]) {
      let held = 0
      for (let at = 0; at < pools.length; at++) if (made.has(pools[at])) held++
      if (made.size > held) release(pools)
    },
    dispose: () => release([]),
  }
}
