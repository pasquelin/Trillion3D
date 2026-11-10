// The pools an image draws, by their sort priority then far to near (`drawOrder.ts`), and a world
// pool's clip matrix and its inverse from its anchor (`drawWords.ts`, `poolClip`): the image's
// inverse taken once, each pool's moved to its anchor.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ParticleEmitter } from '../../../sdk-core/src/fluids/emitter.ts'
import type { ParticlePool } from '../../../sdk-core/src/fluids/particles.ts'
import { mulberry32 } from '../../../math/src/sequence/random.ts'
import { multiplyMatrix4 } from '../../../math/src/matrix/matrix4.ts'
import { invertMatrix4 } from '../../../math/src/matrix/matrix4Inverse.ts'
import { matrixAtRenderOrigin } from '../../../math/src/projection/renderOrigin.ts'
import { drawOrder } from './drawOrder.ts'
import { poolClip } from './drawWords.ts'

/** A pool at `x` along the x axis of sort priority `sortPriority`, drawn unless `gone`. */
function pool(x: number, gone = false, sortPriority?: number) {
  const made = new ParticleEmitter({ capacity: 1, origin: [x, 0, 0], sortPriority }).pool
  made.liveFor = gone ? 0 : 1
  return made
}

test('pools draw by priority, then far to near whatever order they come in, those alike in the order they came', () => {
  const random = mulberry32(3)
  for (const priorities of [[0], [-2, 0, 1, 0.5]])
    for (const count of [0, 1, 2, 3, 7, 16, 37, 100]) {
      const pools = Array.from({ length: count }, (_, i) =>
        pool(
          Math.floor(random() * 9) - 4,
          i % 5 === 4,
          priorities[Math.floor(random() * priorities.length)] || undefined,
        ),
      )
      const expected = pools
        .filter((p) => p.liveFor > 0)
        .map((p, i) => [p, p.spawn.sortPriority ?? 0, p.origin[0] ** 2, i] as const)
        .sort((a, b) => a[1] - b[1] || b[2] - a[2] || a[3] - b[3])
        .map(([p]) => p)
      const into: ParticlePool[] = [pool(99)]
      assert.deepEqual(drawOrder(pools, [0, 0, 0], into), expected, `${count} pools`)
      assert.equal(into.length, expected.length)
    }
  // Smoke of 0 under fire of 1 whatever their places; refused unless finite.
  const smoke = pool(1, false),
    fire = pool(9, false, 1)
  assert.deepEqual(drawOrder([fire, smoke], [0, 0, 0], []), [smoke, fire])
  for (const sortPriority of [Number.NaN, Infinity, '1'])
    assert.throws(
      () => new ParticleEmitter({ capacity: 1, sortPriority } as never),
      /^Error: PARTICLE_LOOK/,
    )
})

test("a world pool's clip is the view's from its anchor, and its inverse the view's moved to it", () => {
  const view = [1.2, 0.1, 0, 0, -0.2, 0.9, 0, 0, 0.05, 0.3, -1.001, -1, 3e3, -40, 5e3, 7e3]
  for (const viewProj of [view, view.map((x, i) => (i === 12 ? x + 1 : x))])
    for (const x of [0, 2.5, 1e4]) {
      const { clip, unclip } = poolClip(pool(x), viewProj)
      const at = matrixAtRenderOrigin(new Float64Array(16), viewProj, [x, 0, 0])
      assert.deepEqual([...clip], [...at])
      const direct = invertMatrix4(new Float64Array(16), at)
      unclip.forEach((u, i) =>
        assert.ok(Math.abs(u - direct[i]) <= 1e-9 * Math.max(1, Math.abs(direct[i])), `${x} ${i}`),
      )
      const round = multiplyMatrix4(new Float64Array(16), unclip, clip)
      round.forEach((v, i) => assert.ok(Math.abs(v - (i % 5 === 0 ? 1 : 0)) < 1e-9))
    }
})
