// The shadow views' descent on stale data (#1618 I5): what no pyramid of the maps saw is seen.
// Split from `traversalSight.test.ts` by subject, as the bound on a test file's lines asks.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslConstants } from '../../../../materials/texture/shaderRule.fixture.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { pagedShadowDescentWgsl } from './traversalWgsl.ts'
import { SUNS_LAYOUT } from '../../../../lighting/shadows/pagedShadow/layout.fixture.ts'
import { descentOcclusion } from './traversalPass.ts'
import { pagedShadowPyramidLast } from '../occlusion/occlusionPass.ts'
import { viewWord, VIEW_BLOCK_WORDS } from '../../../../geometry/dag/viewLayout.ts'
import {
  OCCLUSION_TREE_STALE,
  OCCLUSION_TWO_PASS,
} from '../../../../geometry/dag/shader/occlusionWgsl.ts'

const LAYOUT = SUNS_LAYOUT

// A caster made since the image the maps' pyramid was built at (#1618 I5, the camera's rule,
// `bornSince`): no pyramid of that image saw it, so none culls it — seen in both passes, its box
// never tested; one made before is judged as ever. The block names the first such rank: the
// camera's where the pyramid is the frame right before's, else the first, every placement; the
// camera's tree fitted late is the shadow views' too, with or without a pyramid.
test('a caster born after the map’s pyramid is never culled by it', () => {
  const descent = pagedShadowDescentWgsl(LAYOUT)
  const C = wgslConstants(descent)
  let pass = C.CUT_MAIN
  const read = { boxes: 0 }
  const hiddenEverywhere = () => (read.boxes++, true)
  const box = { center: [0, 0, 0], axes: [], cull: {}, high: [0, 0, 0, 1], low: [0, 0, 0] }
  const run = shaderRun<{ boxSight(lo: number[], hi: number[], w: number): number }>(
    descent,
    ['boxSight'],
    {
      ...C,
      cutView: { occlusion: C.OCCLUSION_TWO_PASS, bornFirst: 10, cameraWorld: [0, 0, 0] },
      cutPass: () => pass,
      ...{ descentMap: () => 3, pagedShadowHandleFromId: (id: number) => ({ id }) },
      descentHeld: { pd: { lightKind: 1 }, box, growth: 0 },
      pagedShadowRenderPrevShift: () => [0, 0, 0],
      pagedShadowRenderPrevStill: () => true,
      pagedShadowDescentHidden: hiddenEverywhere,
    },
  )
  for (pass of [C.CUT_MAIN, C.CUT_POST]) {
    read.boxes = 0
    assert.equal(run.boxSight([0, 0, 0], [1, 1, 1], 12), C.BOX_SEEN, `${pass}: born, seen`)
    assert.equal(read.boxes, 0, `${pass}: born, no pyramid read`)
  }
  pass = C.CUT_MAIN
  assert.equal(run.boxSight([0, 0, 0], [1, 1, 1], 9), C.BOX_OCCLUDED, 'made before: held')

  const W = viewWord
  const camera = new Uint32Array(VIEW_BLOCK_WORDS)
  camera[W('bornFirst')] = 10
  camera[W('occlusion')] = OCCLUSION_TWO_PASS | OCCLUSION_TREE_STALE
  const block = new Uint32Array(VIEW_BLOCK_WORDS)
  const occlusion = (twoPass: boolean, last: boolean) => {
    descentOcclusion(block, camera, twoPass, last)
    return [block[W('occlusion')], block[W('bornFirst')]]
  }
  const both = OCCLUSION_TWO_PASS | OCCLUSION_TREE_STALE
  assert.deepEqual(
    occlusion(true, true),
    [both, 10],
    'the frame before’s pyramid: the camera’s rank',
  )
  assert.deepEqual(occlusion(true, false), [both, 0], 'an older pyramid: every placement')
  assert.deepEqual(occlusion(false, false), [OCCLUSION_TREE_STALE, 0], 'no pyramid: the tree alone')
  // The pyramid is the frame right before's when it was kept at the frame before this one's copy.
  const kept = (keptAt: number) =>
    pagedShadowPyramidLast({
      kept: [],
      occlusion: { prevKept: true, keptAt, copiedAt: 5 },
    } as unknown as Parameters<typeof pagedShadowPyramidLast>[0])
  assert.deepEqual([kept(4), kept(3)], [true, false], 'kept the frame before, then a frame between')
})
