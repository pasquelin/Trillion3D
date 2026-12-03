// The still witness's parts (#1598), from the shipped texts: the nearest velocity's ridge
// (`thinRidge`, `nearestSurfaceWgsl.ts`) — a texel nearer than both its neighbours across an axis by
// three pixel depth errors, which no plane at any slope and no silhouette is —, its mark
// (`RIDGE_MARK`), the slide under which the reprojection carries the witness (`witnessHolds`), and a
// quad's witness the most of its texels' (`quadWord`, `analysisGridWgsl.ts`). The witness the
// reprojection writes image after image is `reprojectKernel.test.ts`'s; the still line it keeps is
// `witnessedLine.test.ts`'s.
// Mutants, each red here: in `nearestSurfaceWgsl.ts` `s/let least=zError\*\$\{RIDGE_DEPTH_ERRORS\}\.0;/let least=zError;/`
// (the threshold), `s/z\[4\]-max\(z\[3\],z\[5\]\)>least/z[4]-min(z[3],z[5])>least/` (a silhouette a
// ridge), `s/,thinRidge\(z,zError\)\);/,false);/` (none told); in `nearestVelocityWgsl.ts`
// `s/\|select\(0u,\$\{RIDGE_MARK\}u,surface\.ridge\);/;/` (none marked); in `reprojectWgsl.ts`
// `s/return dot\(slid,slid\)<\$\{wgslF32/return dot(slid,slid)<=4.0*${wgslF32/` (a slide carried); in
// `analysisGridWgsl.ts` `s/let witness=max\(max\(w\.x,w\.y\),max\(w\.z,w\.w\)\)>>/let witness=w.w>>/`
// (one texel's); in `view.ts` `s/packedWords\[T\.draws \+ 3\] = state\.phases/packedWords[T.draws + 3] = 0/`
// (no phases told).
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslSource } from '../../../../math/src/wgsl/source.fixture.ts'
import { TAA_VIEW } from './bindingsWgsl.ts'
import { runtime } from './frame.fixture.ts'
import { STILL_SLIDE } from './historyWgsl.ts'
import { velocityShader } from './nearestVelocityWgsl.ts'
import { rejectShadingShader } from './rejectionWgsl.ts'
import { reprojectShader, WITNESS_SHIFT } from './reprojectWgsl.ts'

/** A pixel depth error, the wall's device depth (reversed: nearer is greater) and a line's, twenty
 *  errors nearer. */
const E = 1e-4
const WALL = 0.01
const LINE = WALL + 20 * E

const { thinRidge } = shaderRun<{ thinRidge: (z: number[], zError: number) => boolean }>(
  velocityShader(),
  ['thinRidge'],
  {},
)
/** The 3×3's depths of `depth(dx, dy)`, row by row as the nearest surface reads them. */
const around = (depth: (dx: number, dy: number) => number) =>
  Array.from({ length: 9 }, (_, k) => depth((k % 3) - 1, Math.floor(k / 3) - 1))

test('a ridge stands out of both neighbours across an axis by three pixel depth errors: a line either way or a dot, never a plane at any slope nor a silhouette', () => {
  const ridge = (depth: (dx: number, dy: number) => number) => thinRidge(around(depth), E)
  assert.equal(
    ridge(() => WALL),
    false,
    'the wall',
  )
  assert.equal(
    ridge((dx) => (dx === 0 ? LINE : WALL)),
    true,
    'an upright line',
  )
  assert.equal(
    ridge((_, dy) => (dy === 0 ? LINE : WALL)),
    true,
    'a level line',
  )
  assert.equal(
    ridge((dx, dy) => (dx === 0 && dy === 0 ? LINE : WALL)),
    true,
    'a dot',
  )
  for (const a of [-30 * E, -3 * E, 0, 3 * E, 30 * E])
    for (const b of [-30 * E, 0, 30 * E])
      assert.equal(
        ridge((dx, dy) => WALL + a * dx + b * dy),
        false,
        `a plane ${a}, ${b}`,
      )
  assert.equal(
    ridge((dx) => (dx <= 0 ? LINE : WALL)),
    false,
    "a body's silhouette",
  )
  // Its least: three errors.
  assert.equal(
    ridge((dx) => (dx === 0 ? WALL + 2.9 * E : WALL)),
    false,
    'by 2.9 errors',
  )
  assert.equal(
    ridge((dx) => (dx === 0 ? WALL + 3.1 * E : WALL)),
    true,
    'by 3.1 errors',
  )
  // A convex edge's crest, both faces receding: at a grazing view alone.
  assert.equal(
    ridge((dx) => WALL - 2 * E * Math.abs(dx)),
    false,
    'faces receding 2 errors a pixel',
  )
  assert.equal(
    ridge((dx) => WALL - 4 * E * Math.abs(dx)),
    true,
    'faces receding 4 errors a pixel',
  )
})

test("the nearest velocity tells the ridge at the texel's own depths and marks it beside its offset and restart", () => {
  const text = wgslSource(velocityShader())
  assert.match(text, /return NearestSurface\(z,closestZ,offset,[^;]*,thinRidge\(z,zError\)\);/)
  assert.match(
    text,
    /let offsetCode=\(u32\(surface\.offset\.x\+1\)\+u32\(surface\.offset\.y\+1\)\*4u\)\|select\(0u,16u,pixelRestarts\(flags\)\)\|select\(0u,32u,surface\.ridge\);/,
  )
})

test('the reprojection carries a witness where the vector a texel follows slides it under the still slide, as a still quad', () => {
  const view = { viewport: [64, 32, 1 / 64, 1 / 32] }
  const { witnessHolds } = shaderRun<{ witnessHolds: (v: number[]) => boolean }>(
    reprojectShader('rgba16float'),
    ['witnessHolds'],
    { view },
  )
  const slid = (share: number) => [(2 * STILL_SLIDE * share) / 64, 0]
  assert.equal(witnessHolds([0, 0]), true, 'standing')
  assert.equal(witnessHolds(slid(0.99)), true, 'under the slide')
  assert.equal(witnessHolds(slid(1.01)), false, 'past it')
  assert.equal(witnessHolds([0, (2 * STILL_SLIDE * 1.01) / 32]), false, 'past it, down')
})

test("a quad's witness is the most of its four texels', its flags by OR and its edge the least as before", () => {
  const top = 2 ** WITNESS_SHIFT
  const words: Record<string, number> = {
    '2,2': 1 | (200 << 8),
    '3,2': (100 << 8) | (5 * top),
    '2,3': 64 | (255 << 8) | (77 << 16) | (30 * top),
    '3,3': (255 << 8) | (9 * top),
  }
  const reprojected = { load: ([x, y]: number[]) => [words[`${x},${y}`] ?? 0, 0, 0, 0] }
  const { quadWord } = shaderRun<{ quadWord: (q: number[]) => number }>(
    rejectShadingShader('rgba8unorm'),
    ['quadWord'],
    {
      view: { render: [8, 8, 1 / 8, 1 / 8], analysisGrid: [8, 8, 1 / 8, 1 / 8] },
      reprojected,
      nearestSampler: {},
      textureLoad: (t: typeof reprojected, c: number[]) => t.load(c),
      textureDimensions: () => [8, 8],
    },
  )
  assert.equal(quadWord([1, 1]), 1 | 64 | (100 << 8) | (30 * top))
})

test("the pass tells the witness's length, the jitter's phases, in the draws' last word", () => {
  const { temporal, frame } = runtime()
  const uniform = frame(true)!
  const words = new Uint32Array(uniform.buffer, uniform.byteOffset)
  assert.ok(temporal.frame.phases > 1, `${temporal.frame.phases} phases`)
  assert.equal(words[TAA_VIEW.at.draws + 3], temporal.frame.phases)
})
