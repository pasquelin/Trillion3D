// The answer about the sun a small thing's texel holds, through the rounds of the own rays (`trace/ownRaysWgsl.ts`), which write over its record and
// send no ray to the sun. Mutants, each red: the record written whole; the answer kept only from the round just before; its distance let go.
import test from 'node:test'
import assert from 'node:assert/strict'
import { HIT, stage, type Sun } from './sceneTraceHardware.fixture.ts'

/** A texel whose hit casts its own ray to the sun. */
const CASTS = [4, 4] as const

test('the rounds of the own rays, no pass to the sun after them, keep what the ray of their texel said of it', () => {
  const sun: Sun = { half: 0.01, blocked: true }
  const ray = stage({ trace: HIT, light: null, screen: true, sun })
  /** The share of the sun a hit takes once the grid's ray, then a round's at each of `rounds`, met what `sun` becomes; at the texel or `beside` it. */
  const after = (rounds: Partial<Sun>[], beside: readonly [number, number] = CASTS) => {
    ray(0, 0.05, [0, 1, 0], false, CASTS)
    for (const met of rounds) {
      Object.assign(sun, met)
      ray.run.reflectionSceneHitStore([11, 2, 3], [0, 1, 0], [1, 0, 0], 0, [...CASTS], false)
      Object.assign(sun, { shown: false, far: undefined })
    }
    if (beside !== CASTS)
      ray.run.reflectionSceneHitStore([11, 2, 3], [0, 1, 0], [1, 0, 0], 0, [...beside], false)
    return ray.share(beside)
  }
  assert.equal(after([{}]), 0, 'on the thing again')
  assert.equal(after([{ far: 60 }]), 1, 'on another, far behind')
  // Beside it, on what the screen lights: it takes no sun of its own, and the answer waits for what comes after.
  const ground = { shown: true, far: 60 }
  assert.equal(after([ground]), 0)
  assert.equal(after([ground, ground, {}]), 0, 'the thing again after the ground')
  assert.equal(after([ground], [5, 5]), 0, 'a texel beside')
  assert.equal(after([ground, { far: 60 }]), 1)
})
