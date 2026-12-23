// The test of a water against the frustum of an image: its box at rest grown by what its waves move, a hidden surface never seen, one
// without a box always.
import test from 'node:test'
import assert from 'node:assert/strict'
import { onlyWaterUnseen, surfaceInView, waterShown } from './waterShown.ts'
import { encodeMarkedLayers } from '../../frame/render/composeLayers.ts'
import { sheet, wavesAt } from './caustics/plan.fixture.ts'
import type { WaterItem } from './waterWaves.ts'
import { frustumPlanesFromMatrix } from '../../../../math/src/geometry/frustum/frustum.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'

/** A frustum of one plane that cuts: what lies past `at` along `axis`; the five others keep all. */
function past(axis: number, at: number) {
  const planes = new Float64Array(24)
  for (let p = 3; p < 24; p += 4) planes[p] = 1
  planes[axis] = 1
  planes[3] = -at
  return planes
}
const BOX = [0, 2, 0, 10, 2, 10]

test('waves reach the image before the water at rest does', () => {
  const waves = wavesAt(2, 0.4),
    still = sheet(BOX, null),
    waved = sheet(BOX, waves)
  assert.ok(surfaceInView(still, past(1, 1.9)))
  assert.ok(!surfaceInView(still, past(1, 2.1)))
  assert.ok(surfaceInView(waved, past(1, 2 + waves.crest - 0.01)), 'their crest')
  assert.ok(!surfaceInView(waved, past(1, 2 + waves.crest + 0.01)))
  assert.ok(!surfaceInView(still, past(0, 10.01)))
  assert.ok(surfaceInView(waved, past(0, 10.01)), 'pushed aside')
})

test('a surface without a box is in every image; a hidden one in none', () => {
  const waved = sheet(BOX, wavesAt(2))
  assert.ok(surfaceInView({ ...waved, bounds: undefined } as WaterItem, past(1, 1e9)))
  assert.ok(!surfaceInView({ ...waved, hidden: true } as WaterItem, past(1, 0)))
})

test('a surface moved by more than its waves, past any box known of it, is in every image', () => {
  const still = sheet(BOX, null),
    far = past(1, 1e9),
    node = (fields: object) =>
      ({ ...still, drawSource: { node: { waves: null, ...fields } } }) as unknown as WaterItem
  assert.ok(!surfaceInView(still, far))
  assert.ok(surfaceInView(node({ skeleton: {} }), far), 'bones')
  assert.ok(surfaceInView(node({ morphTargetInfluences: [1] }), far), 'a morph')
  assert.ok(surfaceInView(node({ softSource: {} }), far), 'a soft body')
  assert.ok(!surfaceInView(node({ morphTargetInfluences: [] }), far))
  const rewritten = { ...still, drawSource: { ...still.drawSource, dynamic: true } } as WaterItem
  assert.ok(surfaceInView(rewritten, far), 'vertices the page rewrites')
  const offset = { graph: { outputs: { worldPositionOffset: 1 } } }
  assert.ok(surfaceInView({ ...still, surface: offset } as unknown as WaterItem, far), 'an offset')
})

/** A session that draws `blendGpu` under a flat view one unit wide each side of its middle, 640 by 480 pixels, that `BOX` starts
 *  `at` units right of. */
function viewOf(at: number, waterItems: object[], blendGpu = waterItems) {
  const viewProjection = Float64Array.of(1, 0, 0, 0, 0, 0.1, 0, 0, 0, 0, 0, 0, at, 0, 0.5, 1),
    planes = new Float64Array(24),
    retiredItems = blendGpu.filter((item) => 'retired' in item).length
  frustumPlanesFromMatrix(planes, viewProjection)
  return {
    context: {},
    blendState: { blendGpu, waterItems, retiredItems },
    gpu: { targetSize: [640, 480] },
    run: { gate: { cam: { planes, viewProjection } } },
  } as unknown as WebgpuPagesRuntime
}

test('a pane beside a water its material change retired is still drawn: the water alone is unseen', () => {
  const under = sheet(BOX, null),
    pane = {},
    gone = { ...under, retired: true },
    unseen = (blendGpu: object[], waterItems: object[]) =>
      onlyWaterUnseen(viewOf(50, waterItems, blendGpu))
  assert.ok(unseen([under], [under]))
  assert.ok(unseen([gone, under], [gone, under]), 'its generation before is no other')
  assert.ok(!unseen([under, pane], [under]))
  assert.ok(!unseen([gone, under, pane], [gone, under]), 'the pane is drawn')
})

test('a surface the jitter alone brings in is in the image: half a pixel past the edge, no farther', () => {
  // The edge of the image lies at 1 and a pixel of it is 1/320 wide.
  const at = (past: number) => waterShown(viewOf(1 + past / 320, [sheet(BOX, null)]))
  assert.ok(at(0))
  assert.ok(at(0.49))
  assert.ok(!at(0.51))
})

test('the front layer the marking reads asks for no light and no group where the water out of view is all there is', () => {
  const marking = {
      sampledLights: true,
      sampledLightsFrontLayer: true,
      sampledLightsShadowMethod: 'pagedShadowMap',
      sampledLightsPagedShadowMarkPages: true,
    },
    /** Whether the image went on to bind the lights over `blendGpu`. */
    binds = (blendGpu: object[], water: object[]) => {
      const reached = new Error('the lights')
      const rt = Object.defineProperty(viewOf(50, water, blendGpu), 'lights', {
        get() {
          throw reached
        },
      })
      Object.assign(rt.context, marking)
      try {
        encodeMarkedLayers(rt, {} as GPUDevice, {} as GPUCommandEncoder, true)
      } catch (error) {
        assert.equal(error, reached)
        return true
      }
      return false
    },
    water = sheet(BOX, null)
  assert.ok(binds([water, {}], [water]), 'a pane has it drawn')
  assert.ok(!binds([water], [water]))
})
