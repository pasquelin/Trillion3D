// The motion of the occluders the short-range occlusion's search meets (`occlusionWgsl.ts`, `spOccludersOf`): the darkness a moving
// occluder casts on a still surface moves with the occluder, so the screen probes' occlusion keeps, beside its amount, the own motion of the
// samples that set its horizons, each side weighed by the sky it shut, which the temporal pass reads the occlusion's history by.
import test from 'node:test'
import assert from 'node:assert/strict'
import { screenProbeSettings } from '../../../../sdk-core/src/bounce/screenProbeOptions.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { spCommon } from './screen/commonWgsl.ts'
import { kernelShapeOf, occlusionSource } from './screen/kernels.ts'
import { OCCLUSION_BINDINGS } from './screen/occlusionWgsl.ts'
import { code } from './screenProbeUltra.fixture.ts'

type Slice = { arcs: number[]; bent: number[]; light: number[]; moved: number[] }

const B = OCCLUSION_BINDINGS.at

/** The format a layout of the occlusion writes it in, and whether it reads the surfaces' vectors. */
const formatOf = (entries: readonly GPUBindGroupLayoutEntry[]) =>
  entries.find((entry) => entry.binding === B.occlusion)?.storageTexture?.format
const readsVectors = (entries: readonly GPUBindGroupLayoutEntry[]) =>
  entries.some((entry) => entry.binding === B.vectors)

test('a slice weighs each side’s setter by the sky the side shut: a side no sample raised, or that shut none, gives nothing', () => {
  // Mutant: the setter's guard gone (`minus.x>=0.0`) — the side no sample raised adds the motion read at (-1, -1), nine.
  const { spOccludersOf } = shaderRun<{
    spOccludersOf: (lost: number[], minus: number[], plus: number[]) => number[]
  }>(code('occlusion'), ['spOccludersOf'], {
    spOccluderOwn: (at: number[]) => {
      if (at[0] === 3) return [0.3, 0]
      if (at[0] === 5) return [0, 0.6]
      return [9, 9]
    },
  })
  const near = (seen: number[], wanted: number[], what: string) =>
    seen.forEach((v, k) => assert.ok(Math.abs(v - wanted[k]!) < 1e-9, `${what}: ${seen}`))
  near(spOccludersOf([0.2, 0.1], [3, 4], [5, 6]), [0.06, 0.06, 0.3], 'both sides, by their weights')
  near(spOccludersOf([0.2, 0.1], [-1, -1], [5, 6]), [0, 0.06, 0.1], 'the side no sample raised')
  near(spOccludersOf([0, 0.1], [3, 4], [5, 6]), [0, 0.06, 0.1], 'the side that shut no sky')
})

test('the setter of a side is the sample that raised its horizon highest, not the last one searched', () => {
  // A wall facing the eye, a slice straight up the screen: the first sample above the pixel (1.9 pixels up) raises its horizon to 0.5,
  // the last (23 pixels up) to 0.3 only; below, nothing. Only the first one's surface moves. Mutant: every sample of a side taken as its
  // setter (`setter0=centre+offset`): the last one's motion, seven, is read.
  const centre = [20.5, 20.5]
  const first = centre[1]! - 1 - 32 / 36
  const { spSliceArcs } = shaderRun<{
    spSliceArcs: (...args: unknown[]) => Slice
  }>(code('occlusion'), ['spSliceArcs'], {
    sp: { size: [64, 64, 16, 0], occlusion: [2, 3, 0.3, 1] },
    spHorizonCos: (at: number[], ...rest: number[]) => {
      const current = rest.at(-1)!
      const up = centre[1]! - at[1]!
      if (up > 0 && up < 3) return Math.max(current, 0.5)
      return up > 20 ? Math.max(current, 0.3) : current
    },
    spOccluderOwn: (at: number[]) => (Math.abs(at[1]! - first) < 1e-6 ? [0.25, -0.5] : [7, 7]),
  })
  const s = { lit: true, P: [0, 0, 0], N: [0, 0, 1], z: 0.5 }
  const [right, up, back, V] = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
    [0, 0, 1],
  ]
  const slice = spSliceArcs(Math.PI / 2, centre, s, V, right, up, back, 10, [0.5, 0.5])
  const [x, y, weight] = slice.moved as [number, number, number]
  // The side's sky shut from its lowest horizon to 0.5: a half less (1 + cos(2 acos 0.5)) / 4, an eighth.
  assert.ok(Math.abs(weight - 0.125) < 0.01, `the sky the side shut: ${weight}`)
  assert.ok(
    Math.abs(x / weight - 0.25) < 1e-9 && Math.abs(y / weight + 0.5) < 1e-9,
    `${slice.moved}`,
  )
})

/** The occlusion's kernel at the pixel (10, 10) of a 64 by 64 image, each of its two slices half its sky open and its occluders' weighed
 *  motion `moved`: the texel it stores. */
function stored(moved: number[]) {
  const occlusionOut = {}
  let texel: number[] | undefined
  const { occlusion } = shaderRun<{ occlusion: (id: number[]) => void }>(
    code('occlusion'),
    ['occlusion'],
    {
      sp: { size: [64, 64, 16, 0], occlusion: [2, 3, 0.3, 1], frames: [0, 0, 0, 0] },
      occlusionOut,
      spSurfaceAt: () => ({ lit: true, P: [0, 0, 0], N: [0, 0, 1], z: 0.5 }),
      spDepthOf: () => 10,
      viewToEye: () => [0, 0, 1],
      worldAt: (at: number[]) => [at[0], -at[1]!, 0],
      blueNoiseVec2: () => [0.5, 0.5],
      spSliceArcs: (): Slice => ({
        arcs: [0.25, 0.5],
        bent: [0, 0, 0.25],
        light: [0, 0, 0],
        moved,
      }),
      textureStore: (target: object, _at: number[], value: number[]) => {
        if (target === occlusionOut) texel = value
      },
    },
  )
  occlusion([10, 10, 0])
  return texel!
}

test('the pass keeps the weighed mean of its occluders’ motion beside the bent normal where they shut a step of the word of the sky, else none', () => {
  // Two slices of (0.01, 0.015) over a weight of 0.1 each, the sky the normal could see one: the mean (0.1, 0.15), in the half floats of the
  // second word, its least bit set. Mutants: the sum kept undivided, (0.02, 0.03); the step gone, a shut sky of 0.002 kept as a motion.
  const { spOccludersRead } = shaderRun<{ spOccludersRead: (word: number) => number[] }>(
    code('occlusion'),
    ['spOccludersRead'],
    {},
  )
  const [x, y, held] = spOccludersRead(stored([0.01, 0.015, 0.1])[1]!)
  assert.equal(held, 1, 'an occluder set it')
  assert.ok(Math.abs(x! - 0.1) < 1e-3 && Math.abs(y! - 0.15) < 1e-3, `the mean motion: ${x}, ${y}`)
  assert.equal(stored([0.01, 0.015, 0.001])[1], 0, 'a shut sky under a step of the word: none')
  assert.deepEqual(spOccludersRead(0), [0, 0, 0], 'the word zero is none')
})

test('the screen probes’ occlusion keeps its occluders’ motion and reads the vectors for it, the irradiance field’s keeps the amount alone', () => {
  for (const screenProbes of ['high', 'ultra'] as const) {
    const shape = kernelShapeOf(screenProbeSettings({ screenProbes }))
    assert.equal(shape.occlusion.moving, true, screenProbes)
    const probes = occlusionSource(shape)
    const field = occlusionSource({ ...shape, occlusion: { ...shape.occlusion, moving: false } })
    const bent = shape.occlusion.bentNormal
    assert.equal(formatOf(probes.entries), bent ? 'rg32uint' : 'rgba16float', screenProbes)
    assert.equal(formatOf(field.entries), bent ? 'r32uint' : 'r32float', screenProbes)
    assert.deepEqual(
      [readsVectors(probes.entries), readsVectors(field.entries)],
      [true, false],
      screenProbes,
    )
    assert.match(probes.code, /occluders\+=found\.moved;/)
    assert.doesNotMatch(field.code, /spOccludersOf|occluders/)
    assert.notEqual(probes.key, field.key)
  }
  // The level without the bent normal keeps the motion in the half floats beside the amount, one where it is set.
  const high = occlusionSource(kernelShapeOf(screenProbeSettings({ screenProbes: 'high' })))
  assert.match(high.code, /vec4f\(round\(saturate\(visibility\)\*255\.0\)\/255\.0,occluders\)/)
})

test('the depth the search measures each sample by computes the projection’s own measure alone, the other never', () => {
  // What pays for the occluders' motion: the horizon search asks it of every sample. Mutant: both measures computed and one selected —
  // the one never read throws here.
  const depthOf = (perspective: boolean) => {
    const { spDepthOf } = shaderRun<{ spDepthOf: (p: number[]) => number }>(
      wgslModule(spCommon([4, 2])),
      ['spDepthOf'],
      {
        reflectionView: { slab: [1, 0, 0, 1] },
        slabPerspective: () => perspective,
        surfaceLinearDepth: () => {
          if (!perspective) throw new Error('the clip depth computed under an orthographic camera')
          return 7
        },
        viewEyeDistance: () => {
          if (perspective)
            throw new Error('the distance along the view computed under a perspective')
          return 3
        },
      },
    )
    return spDepthOf([0, 0, 0])
  }
  assert.deepEqual([depthOf(true), depthOf(false)], [7, 3])
})
