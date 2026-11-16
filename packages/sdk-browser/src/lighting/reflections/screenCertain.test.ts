// What the screen stage vouches for (`reflectionSeen`, `reflectionHitCertain`, `seen.ts`), run in JavaScript by `shaderRun`: a ray that
// went behind a surface thinner on the screen than the four texels past its hit — a face seen edge-on that it skims past the edge of, a thin
// plate — is handed on where the fields hold that surface, told at the point it met (the screen's light standing where no stage vouches for
// it, `sceneStage.test.ts`; the meshes' fields stage traces such a ray from short of that point by the screen's thickness, so that a plate
// thinner than it is met: `../../modules/reflections/trace/meshesNear.test.ts`); one on a surface no field holds, or past which the ray stays
// behind the depth, is the screen's. Where the scene stage goes on through the triangles, a sharp ray's hit at its surface's silhouette on the
// depth image (`reflectionHitOnSilhouette`) is handed on as well: the outline is the triangles'.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { REFLECTION_COUNTS } from './constants.ts'
import { reflectionSeenWgsl } from './seen.ts'

/** The screen's depth (reversed: larger is nearer): a surface at `SURFACE` over the rows `rows` of pixels, the background far behind
 *  elsewhere. The ray walks up the screen from row 150, receding, and meets the surface at row 100, a hair behind it. */
const SURFACE = 0.4501
const BACKGROUND = 0.1
/** The ray's screen span, 140 pixels up, its metres along it (`reflectionRayDistance`: a metre a pixel, no perspective between its ends), and
 *  its hit, 50 pixels up: 0.45 deep, behind the surface by a ten-thousandth. */
const SPAN = 140
const HIT = 50
/** The row the hit lands on: 50 pixels up from row 150. */
const HIT_ROW = 100
const ray = { o: [100, 150, 0.5], d: [0, -SPAN, -0.14], end: 1, wb: 1, we: 1, start: 0, span: SPAN }
const marched = {
  t: HIT / SPAN,
  plane: [SURFACE, 0, 0],
  pixel: [100.5, 100.5],
  front: false,
  steps: 9,
  above: 40 / SPAN,
}

type Seen = { answer: { hit: boolean; distance: number }; left: number }

/** The march's relative thickness, the reflections' default (`reflectionRelativeDepthThickness`). */
const THICKNESS = 0.005

/** What `seen` is run with besides the surface's rows: whether the fields hold the surface, whether the scene stage goes on through the
 *  triangles, how rough the ray's lobe is, the depth of the rows under the surface (the background by default), and how much nearer the
 *  surface stands a row up (none by default: a face seen square; a plane's device depth is affine on the screen). */
type Asked = { field?: boolean; triangles?: boolean; rough?: number; under?: number; slope?: number }

/** The screen stage's answer to the ray over a surface covering the rows `[top, bottom)`, at `SURFACE` on the hit's row (`Asked` says the rest). */
function seen(
  top: number,
  bottom: number,
  { field = true, triangles = true, rough = 0, under = BACKGROUND, slope = 0 }: Asked = {},
) {
  const depth = (row: number) =>
    row >= top && row < bottom
      ? SURFACE + slope * (HIT_ROW - row)
      : row >= bottom
        ? under
        : BACKGROUND
  const run = shaderRun<{ reflectionSeen: (...args: unknown[]) => Seen }>(
    wgslModule(reflectionSeenWgsl(1)),
    ['reflectionSeen'],
    {
      view: { viewport: [200, 200, 0, 0] },
      // A perspective's slab, its far plane at depth 0: the thickness is a share of the depth.
      reflectionView: { thickness: THICKNESS, slab: [1, 0, 1, 1] },
      reflectionDone: (bit: number) =>
        bit !== REFLECTION_COUNTS.REFLECTION_SCENE_TRIANGLES || triangles,
      reflectionSceneAnswers: () => false,
      surfaceFlagsAt: () => (field ? 1 : 0),
      hasDistanceFieldRepresentation: (flags: number) => flags !== 0,
      viewEyeDistance: () => 10,
      reflectionEdgeNoise: () => 0.5,
      hizLevelCount: () => 4,
      hizCellNearest: (cell: number[]) => Math.max(depth(2 * cell[1]!), depth(2 * cell[1]! + 1)),
      hizFrontDepth: (pixel: number[]) => depth(pixel[1]!),
      worldAt: () => [0, 1, 0],
      reflectionSeenAnswer: () => ({ color: [1, 0, 0], hit: true, distance: HIT }),
    },
  )
  return run.reflectionSeen([0, 0, 0], [0, 1, 0], { R: [0, 1, 0], rough }, 0, ray, 0, marched, [0, 0])
}

test('a ray skimming past the edge of a face seen edge-on, a sliver two pixels high, is handed on at the point it met', () => {
  const skim = seen(98, 102)
  assert.equal(skim.answer.hit, false, 'not the face')
  assert.ok(Math.abs(skim.left - HIT) < 1e-6, `told at ${skim.left} m, its hit's distance: met`)
})

// Every pixel round the hit's tile is the surface's too: no silhouette there, the triangles answering or not.
test('a ray that goes on behind a surface the screen shows broad past its hit is the screen’s', () => {
  const broad = seen(0, 102)
  assert.equal(broad.answer.hit, true)
  assert.equal(broad.answer.distance, HIT)
})

test('a thin surface no field holds stays the screen’s: nothing else could show it', () => {
  assert.equal(seen(98, 102, { field: false }).answer.hit, true)
})

// The surface's last row is the hit's: the row under it, a pixel round the hit's tile, is the background, far behind. Mutant: the
// silhouette's test left out (`reflectionHitHanded` without `reflectionHitOnSilhouette`) — the screen keeps the hit, and the outline is its raster's.
test('a sharp hit at its surface’s silhouette is handed on, at the point it met, where the triangles answer: the outline is theirs', () => {
  const edge = seen(0, 101)
  assert.equal(edge.answer.hit, false, 'not the screen’s')
  assert.ok(Math.abs(edge.left - HIT) < 1e-6, `told at ${edge.left} m, its hit's distance: met`)
})

// The surface's last row again, a nearer surface under it: the hit is beside the edge of what covers it, where a ray that clips that edge
// between two pixels' samples goes on to the surface behind.
test('a sharp hit beside the edge of a nearer surface is handed on too', () => {
  assert.equal(seen(0, 101, { under: 0.6 }).answer.hit, false)
})

// Its depth a hundredth nearer a row up, four times the thickness there: the pixels round the hit differ by more than it, but along
// one line. Mutant: the break read as either neighbour's step from the tile — every hit on an oblique face goes to the triangles.
test('a sharp hit on a face seen obliquely, inside it, stays the screen’s', () => {
  assert.equal(seen(0, 102, { slope: 0.01 }).answer.hit, true)
})

test('the same hit stays the screen’s where the triangles do not answer this image, or for a lobe they do not show', () => {
  assert.equal(seen(0, 101, { triangles: false }).answer.hit, true, 'no triangles: the field would round it')
  assert.equal(seen(0, 101, { rough: 0.5 }).answer.hit, true, 'a rough lobe: its light, not its shape')
})
