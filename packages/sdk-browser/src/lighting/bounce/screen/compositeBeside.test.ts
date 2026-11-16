// The composite's mark of the texels beside a mover's (#1598, `spCompositeTexel`, `spBesideMover`, `compositeWgsl.ts`, run in JavaScript by
// `shaderRun` over a probe's accumulated rays): a ray lands in one of the four texels round its point, so a texel's history holds the
// light of the directions up to a texel from its centre. Each of the eight texels round one a mover's ray fell in, across the octahedron's
// folds, carries `SP_BESIDE_MOVER` on its code, a ray in it or none; the texel the mover's ray fell in keeps its code negative and
// unmarked; one two texels off, or any texel of a probe no mover's ray met, keeps its code as it was. The probes' temporal filter reads
// the mark (`screenProbeLeadingStrip.test.ts`, `probeFilter.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { BESIDE_MOVER, COMPOSITE, GATHER } from '../probeFilter.fixture.ts'

/** The words of a texel's accumulator, the hit's and the moving weight's among them, and one ray's moving weight (all the rays' share). */
const WORDS = 6
const HIT = 4
const MOVING = 5
const ONE_RAY = Math.floor(4294967295 / (GATHER * GATHER))
/** The distance of every ray's hit, metres. */
const DISTANCE = 2

/** The bits of a float, as the accumulator keeps a hit's distance. */
const bitsOf = (x: number) => new Uint32Array(new Float32Array([x]).buffer)[0]!

type Run = {
  spCompositeTexel: (atlas: number[], texelLane: number, valid: boolean, moved: boolean) => void
  spHitCode: (distance: number) => number
}

/** The codes the composite writes over a probe whose rays fell in the texels `rays` (`'x,y'`), those of `movers` among them a mover's, the
 *  probe's `moved` as the kernel hands it (a ray of the probe met what moves). */
function codes(rays: readonly string[], movers: readonly string[], moved = movers.length > 0) {
  const accumulated = new Array<number>(GATHER * GATHER * WORDS).fill(0)
  for (let lane = 0; lane < GATHER * GATHER; lane++)
    accumulated[lane * WORDS + HIT] = bitsOf(655.04)
  for (const key of rays) {
    const [x, y] = key.split(',').map(Number)
    const base = (y! * GATHER + x!) * WORDS
    accumulated[base] = accumulated[base + 1] = accumulated[base + 2] = ONE_RAY
    accumulated[base + 3] = 1
    accumulated[base + HIT] = bitsOf(DISTANCE)
    accumulated[base + MOVING] = movers.includes(key) ? ONE_RAY : 0
  }
  const written = new Map<string, number>()
  const gatherOut = {}
  const run = shaderRun<Run>(COMPOSITE, ['spCompositeTexel', 'spHitCode'], {
    accumulated,
    gatherOut,
    sp: { mode: [0, 0, 0, 0] },
    spMaxRay: () => 1,
    spTargetDither: () => 0.5,
    textureStore: (texture: object, at: number[], value: number[]) => {
      if (texture === gatherOut) written.set(String(at), value[3]!)
    },
  })
  for (let lane = 0; lane < GATHER * GATHER; lane++) run.spCompositeTexel([0, 0], lane, true, moved)
  return { written, code: run.spHitCode(DISTANCE) }
}

test('the eight texels round one a mover’s ray fell in carry the mark on their code, a ray in them or none; two texels off, none', () => {
  const rays = ['3,2', '4,2', '5,2', '2,3']
  const { written, code } = codes(rays, ['3,2'])
  assert.ok(code > 0 && code < BESIDE_MOVER, `${code}`)
  assert.equal(written.get('3,2'), -code, 'the mover’s own texel: its code negative, no mark')
  assert.equal(written.get('4,2'), code + BESIDE_MOVER, 'a ray beside it: marked')
  assert.equal(written.get('2,3'), code + BESIDE_MOVER, 'across the corner: marked')
  assert.equal(written.get('2,1'), BESIDE_MOVER, 'no ray beside it: marked, its code none')
  assert.equal(written.get('5,2'), code, 'two texels off: as it was')
  assert.equal(written.get('6,6'), 0, 'far: none')
  const marked = [...written].filter(([, w]) => Math.abs(w) >= BESIDE_MOVER).map(([key]) => key)
  assert.equal(marked.length, 8, `${marked}`)
})

test('across the octahedron’s fold: (0, 6) stands beside (0, 1), (0, 3) does not', () => {
  assert.equal(codes(['0,6'], ['0,6']).written.get('0,1'), BESIDE_MOVER)
  assert.equal(codes(['0,3'], ['0,3']).written.get('0,1'), 0)
})

test('a probe no mover’s ray met marks no texel, and the kernel says so from the probe’s bytes summed before any texel is written', () => {
  const { written, code } = codes(['3,2', '4,2'], [])
  assert.equal(written.get('4,2'), code)
  assert.ok([...written.values()].every((w) => w >= 0 && w < BESIDE_MOVER))
  // The gate itself: a probe the kernel calls unmoved reads no neighbour, whatever its accumulators hold.
  assert.equal(codes(['3,2', '4,2'], ['3,2'], false).written.get('4,2'), code)
  assert.match(
    COMPOSITE,
    /workgroupBarrier\(\);\n let moved=atomicLoad\(&movingBytes\)>0u;\n[^\n]*\n for\(var texelLane=lane;texelLane<SP_TEXELS;texelLane\+=SP_RAYS\)\{spCompositeTexel\(atlas,texelLane,valid,moved\);\}/,
  )
})
