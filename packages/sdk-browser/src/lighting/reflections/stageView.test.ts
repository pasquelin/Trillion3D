// The two views of the reflections' state (#1598), the shipped WGSL run as JavaScript by `shaderRun`: the stage that answered a ray, in the
// fixed colour each stage writes in place of its ray's light while `'reflection-stages'` is drawn (`stageViewWgsl.ts`), the light itself
// otherwise; and the colour `'reflection-history'` paints a history texel's state by (`debugViewWgsl.ts`). The scene stage's end is told
// in `miss.test.ts`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { REFLECTION_COUNTS } from './constants.ts'
import { REFLECTION_DEBUG_WGSL } from './debugViewWgsl.ts'
import { REFLECTION_STAGE_VIEW_WGSL } from './stageViewWgsl.ts'
import { STAGE_HUES, STAGES } from './stageView.fixture.ts'
import { MESHES_PROGRAM, meshRayRun } from '../../modules/reflections/kit.fixture.ts'
import { radianceCacheProgram } from './radianceCache/wgsl.ts'
import { WORD_LIGHT_FORMAT } from '../../gpu/core/lightAtlasFormat.ts'
import { lanesOf, reflections } from './viewLanes.fixture.ts'

const LIGHT = [0.1, 0.2, 0.3]

const stageView = (on: boolean) =>
  shaderRun<{
    reflectionStageColour: (stage: number) => number[]
    reflectionShownBy: (radiance: number[], stage: number) => number[]
  }>(wgslModule(REFLECTION_STAGE_VIEW_WGSL), ['reflectionStageColour', 'reflectionShownBy'], {
    reflectionDone: (bit: number) => on && bit === REFLECTION_COUNTS.REFLECTION_STAGE_VIEW,
  })

test('each stage paints its own colour, its three channels on or off, while the view is drawn; the light itself otherwise (kills: a hue packed in the wrong place, the flag unread)', () => {
  const on = stageView(true)
  for (const [k, stage] of STAGES.entries()) {
    assert.deepEqual(Array.from(on.reflectionStageColour(k)), STAGE_HUES[stage], stage)
    assert.deepEqual(Array.from(on.reflectionShownBy(LIGHT, k)), STAGE_HUES[stage])
    assert.deepEqual(
      Array.from(stageView(false).reflectionShownBy(LIGHT, k)),
      LIGHT,
      `${stage}, off`,
    )
  }
  const hues = STAGES.map((stage) => STAGE_HUES[stage].join())
  assert.equal(new Set(hues).size, hues.length, 'no two stages alike')
})

test('the meshes’ fields stage writes its colour for a hit it answers while the view is drawn, the hit’s light otherwise', () => {
  const ray = {
    R: [Math.SQRT1_2, 0, Math.SQRT1_2],
    field: { fieldVoxel: 0, fieldSlope: 0 },
    meets: 50,
    cellIndex: () => 0,
  }
  const written = (stages: boolean) =>
    Array.from(meshRayRun({ ...ray, stages }).stores[0]!.radiance)
  assert.deepEqual(written(true), STAGE_HUES.meshes)
  assert.deepEqual(written(false), LIGHT)
})

test('the screen, the scene and the radiance cache write their answer through the view: the screen’s, the stage the scene ended at, the cache’s', () => {
  assert.ok(
    MESHES_PROGRAM.includes(
      'freshPack(reflectionShownBy(b.radiance,REFLECTION_STAGE_SCREEN),b.distance,',
    ),
  )
  assert.ok(
    MESHES_PROGRAM.includes(
      'freshPack(reflectionShownBy(b.radiance,reflectionAnswered),b.distance,',
    ),
  )
  assert.ok(
    radianceCacheProgram(WORD_LIGHT_FORMAT).includes(
      'freshPack(reflectionShownBy(reflectionClampRay(reflectionFogged(lit,own.P,R*reach)),REFLECTION_STAGE_CACHE),reach,false)',
    ),
  )
})

/** Both layers' flags the view writes for an image staged with the frame's fields `frame`: the opaque layer's, then the front's. */
const layerFlags = (frame: object) =>
  lanesOf({ settings: reflections({}), ...frame })
    .words('scene')
    .slice(2, 4)

test('the view’s flag rides both layers’ flags of an image that draws the view, neither’s elsewhere', () => {
  const bit = REFLECTION_COUNTS.REFLECTION_STAGE_VIEW
  for (const word of layerFlags({ stageView: true })) assert.equal(word & bit, bit)
  for (const word of layerFlags({ stageView: false })) assert.equal(word & bit, 0)
})

// Mutant: the word not written — the resolve would read no own ray an image cast.
test('the own rays’ word rides the opaque layer’s flags of an image that casts them, the front layer’s never, no image’s that casts none', () => {
  const bit = REFLECTION_COUNTS.REFLECTION_OWN_RAYS
  assert.deepEqual(
    [...layerFlags({ ownRays: true })].map((word) => word & bit),
    [bit, 0],
  )
  assert.deepEqual(
    [...layerFlags({ ownRays: false })].map((word) => word & bit),
    [0, 0],
  )
})

/** The colour the view of the histories paints the texel `historyPack` writes of `count` images, `mover`, `settled` images settled, the
 *  accumulation having written it this image (`written`), the setting's twelve images. */
function shade(count: number, { mover = false, settled = 0, written = true } = {}) {
  const run = shaderRun<{
    historyPack: (...words: unknown[]) => number[]
    reflectionHistoryShade: (h: number[], written: boolean) => number[]
  }>(REFLECTION_DEBUG_WGSL, ['historyPack', 'reflectionHistoryShade'], {
    reflectionView: { denoise: [12, 0, 0, 0] },
  })
  return Array.from(
    run.reflectionHistoryShade(run.historyPack(LIGHT, 7.5, 0.01, count, mover, settled), written),
  )
}

test('a history is painted red where it restarted, magenta where it reflected a mover, blue where it was handed on, green settled, else grey by its images — the first that holds (kills: an order or a mark read wrong)', () => {
  assert.deepEqual(shade(0, { mover: true, written: false }), [1, 0, 0], 'restarted')
  assert.deepEqual(shade(5, { mover: true, written: false, settled: 3 }), [1, 0, 1], 'a mover’s')
  assert.deepEqual(shade(5, { written: false, settled: 3 }), [0, 0, 1], 'handed on')
  assert.deepEqual(shade(12, { settled: 3 }), [0, 1, 0], 'settled')
  assert.deepEqual(shade(6), [0.5, 0.5, 0.5], 'half the setting’s images')
  assert.deepEqual(shade(24), [1, 1, 1], 'full')
})
