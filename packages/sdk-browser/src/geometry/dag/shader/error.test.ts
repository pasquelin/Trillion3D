// The cut's Node oracle measures an error as the kernel does (`error.ts`): its edge scales are the
// shipped `edgeScalesAt` run in JavaScript, sphere for sphere — before the eye, off its axis,
// across the near plane, behind it, around the eye, and orthographic —, so the oracle cannot keep a
// metric the kernel left.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { xorshiftRandom } from '../../../../../math/src/sequence/random.ts'
import { DAG_EDGE_SCALES_WGSL } from './error.ts'
import { edgeScalesAt } from '../oracle/math.fixture.ts'

test('the oracle’s edge scales are the kernel’s, sphere for sphere', () => {
  const kernel = shaderRun<{
    edgeScalesAt(c: number[], r: number, near: number, perspective: boolean): number[]
  }>(DAG_EDGE_SCALES_WGSL, ['edgeScalesAt'], {})
  const next = xorshiftRandom(0x9e3779b9),
    near = 0.1
  // The branches a random sphere seldom meets, each taken: the eye at its centre, a sphere across
  // the near plane, one centred on it, one behind the eye, one just past the near plane, one off
  // the axis across it.
  const forced: [number[], number][] = [
    [[0, 0, 0], 1],
    [[0, 0, -0.05], 0.2],
    [[1, 0, -0.1], 0.5],
    [[0, 0, 2], 0.5],
    [[0, 0, -0.12], 0.03],
    [[3, 0, -0.08], 0.05],
  ]
  const random = Array.from({ length: 4000 }, (): [number[], number] => [
    [(next() - 0.5) * 40, (next() - 0.5) * 40, 5 - next() * 60],
    next() ** 3 * 10,
  ])
  for (const [k, [c, r]] of [...forced, ...forced, ...random].entries()) {
    const perspective = k < forced.length || k % 8 !== 0
    const want = kernel.edgeScalesAt(c, r, near, perspective),
      got = edgeScalesAt(c[0], c[1], c[2], r, near, perspective)
    // The kernel's `inverseSqrt` against the oracle's root and quotient: a few ulps of a double;
    // the same infinity, or both NaN, agree.
    got.forEach((value, i) =>
      assert.ok(
        value === want[i] ||
          (Number.isNaN(value) && Number.isNaN(want[i])) ||
          Math.abs(value - want[i]) <= 1e-12 * Math.max(1, Math.abs(want[i])),
        `${c}, ${r}, ${perspective}: ${got} for ${want}`,
      ),
    )
  }
})
