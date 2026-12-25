// The family's reference draws the light the bodies send back on one lobe sample in `REFLECTED_STRIDE`, picked by a base-3 Halton sequence, and their
// emission on every one (`lobeMean`, `runtimeFamilyExpect.ts`): its mean stays the one every sample drawing both finds, where
// every stride-th sample of the lobe's Hammersley draws would look within a sixteenth of a turn alone.
import test from 'node:test'
import assert from 'node:assert/strict'
import { lcgRandom } from '../../../packages/math/src/sequence/random.ts'
import type { FamilyCase, Shape } from './runtimeFamilyCases.ts'
import { lobeMean, REFLECTED_STRIDE, TOLERANCE } from './runtimeFamilyExpect.ts'

/** A still, opaque shape. */
const still = (
  kind: Shape['kind'],
  size: Shape['size'],
  centre: Shape['centre'],
  emission: Shape['emission'],
  albedo: Shape['albedo'],
): Shape => ({
  ...{ kind, size, centre, emission, albedo },
  ...{ yaw: 0, pitch: 0, opacity: 1, move: [0, 0, 0], weight: 0 },
})

// An emitting ceiling, a grey disc under it that sends back what the mirror floor shows it of the ceiling, and a red lamp beside
// it: the floor's rough lobe, looked at slant, meets the disc's underside, the lamp and the ceiling.
const c: FamilyCase = {
  seed: 3,
  shapes: [
    still('quad', [1000, 1000, 0], [0, 10, 0], [1, 1, 1], [0, 0, 0]),
    still('disc', [1.5, 0, 0], [0.5, 1, 0], [0, 0, 0], [0.5, 0.5, 0.5]),
    still('sphere', [0.4, 0, 0], [-0.6, 0.8, 0.3], [2, 0.2, 0.2], [1, 1, 1]),
  ],
  floor: { metal: true, roughness: 0.25, albedo: [1, 1, 1] },
  eye: [0, 5, 0],
  target: [0, 0, 0],
  fov: 50,
  temporal: false,
}

// The disc's underside fills most of the lobe and emits nothing: the whole mean is light sent back, the stride's whole noise.
test('the lobe drawing the light sent back on a spread share of its samples finds the mean every sample finds', () => {
  const v: [number, number, number] = [-0.6, 0.8, 0]
  const every = lobeMean(c, [0, 0, 0], v, 4096, lcgRandom(5), 1)
  // Eight draws of the strided mean: their average within 3% of the full one, each within the proof's tolerance.
  const draws = Array.from({ length: 8 }, (_, k) =>
    lobeMean(c, [0, 0, 0], v, 4096, lcgRandom(k + 1), REFLECTED_STRIDE),
  )
  for (let m = 0; m < 3; m++) {
    const mean = draws.reduce((sum, d) => sum + d[m], 0) / draws.length
    assert.ok(
      Math.abs(mean - every[m]) <= 0.03 * every[m] + 0.002,
      `channel ${m}: ${mean} against ${every[m]}`,
    )
    for (const d of draws)
      assert.ok(
        Math.abs(d[m] - every[m]) <= TOLERANCE.relative * every[m] + TOLERANCE.absolute,
        `channel ${m}: a draw ${d[m]}`,
      )
  }
})
