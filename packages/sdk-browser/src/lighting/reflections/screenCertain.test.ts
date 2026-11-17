// What the screen stage vouches for (`reflectionSeen`, `reflectionHitCertain`, `seen.ts`), run in JavaScript by `shaderRun`: a ray that
// went behind a surface thinner on the screen than the four texels past its hit — a face seen edge-on that it skims past the edge of, a thin
// plate — is handed on where the fields hold that surface, told at the point it met (the screen's light standing where no stage vouches for
// it, `sceneStage.test.ts`; the meshes' fields stage traces such a ray from short of that point by the screen's thickness, so that a plate
// thinner than it is met: `../../modules/reflections/trace/meshesNear.test.ts`); one on a surface no field holds, or past which the ray stays
// behind the depth, is the screen's.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { reflectionSeenWgsl } from './seen.ts'

/** The screen's depth (reversed: larger is nearer): a surface at `SURFACE` over the rows `rows` of pixels, the background far behind
 *  elsewhere. The ray walks up the screen from row 150, receding, and meets the surface at row 100, a hair behind it. */
const SURFACE = 0.4501
const BACKGROUND = 0.1
/** The ray's screen span, 140 pixels up, its metres along it (`reflectionRayDistance`: a metre a pixel, no perspective between its ends), and
 *  its hit, 50 pixels up: 0.45 deep, behind the surface by a ten-thousandth. */
const SPAN = 140
const HIT = 50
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

/** The screen stage's answer to the ray over a surface covering the rows `[top, bottom)`, whose flags say the fields hold it where `field`. */
function seen(top: number, bottom: number, field = true) {
  const depth = (row: number) => (row >= top && row < bottom ? SURFACE : BACKGROUND)
  const run = shaderRun<{ reflectionSeen: (...args: unknown[]) => Seen }>(
    wgslModule(reflectionSeenWgsl(1)),
    ['reflectionSeen'],
    {
      view: { viewport: [200, 200, 0, 0] },
      reflectionDone: () => true,
      reflectionSceneAnswers: () => false,
      surfaceFlagsAt: () => (field ? 1 : 0),
      hasDistanceFieldRepresentation: (flags: number) => flags !== 0,
      hizLevelCount: () => 4,
      hizCellNearest: (cell: number[]) => Math.max(depth(2 * cell[1]!), depth(2 * cell[1]! + 1)),
      hizFrontDepth: (pixel: number[]) => depth(pixel[1]!),
      worldAt: () => [0, 1, 0],
      reflectionSeenAnswer: () => ({ color: [1, 0, 0], hit: true, distance: HIT }),
    },
  )
  return run.reflectionSeen([0, 0, 0], [0, 1, 0], { R: [0, 1, 0] }, 0, ray, 0, marched, [0, 0])
}

test('a ray skimming past the edge of a face seen edge-on, a sliver two pixels high, is handed on at the point it met', () => {
  const skim = seen(98, 102)
  assert.equal(skim.answer.hit, false, 'not the face')
  assert.ok(Math.abs(skim.left - HIT) < 1e-6, `told at ${skim.left} m, its hit's distance: met`)
})

test('a ray that goes on behind a surface the screen shows broad past its hit is the screen’s', () => {
  const broad = seen(0, 102)
  assert.equal(broad.answer.hit, true)
  assert.equal(broad.answer.distance, HIT)
})

test('a thin surface no field holds stays the screen’s: nothing else could show it', () => {
  assert.equal(seen(98, 102, false).answer.hit, true)
})
