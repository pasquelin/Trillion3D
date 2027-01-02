// What no frame waits for is started by the one list a frame entry and prepare's end run
// (`startProgramsAhead`), once the asks the first image waits for were issued: each starter of the
// list is reached, in a scene where each has something to start — the imprints' classes, those of
// the classes declared ahead included, the
// displaced classes, the classes of the surfaces the scene declares ahead of their pages and their
// displaced pipelines (`startDeclaredClasses`, #1677), the lobed lit program, the front stage — again for the traced reflections'
// front layer, which no image waits for (`askTraceFrontStage`, #1677) —, the object shadows' depth stage, the
// sorted translucency's combination and the temporal pass's smaller translucency steps —, and none
// holds a frame (the water's subgroup tile list is its code's, started once its programs landed:
// `modules/water/passes/waterWaved.test.ts`); the transparents' stages are started where a class
// move retired every transparent too, which the move back draws at the next image.
import test from 'node:test'
import assert from 'node:assert/strict'
import { startProgramsAhead } from './framePipelines.ts'
import { census } from './framePipelines.fixture.ts'
import { settledRt } from './hold.fixture.ts'
import { gatedDevice } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { pipelinesCompiling, track } from '../../lighting/deferred/compileLedger.ts'
import {
  oitCombinePipelines,
  sortedTranslucencyArrived,
} from '../../modules/sortedTranslucency/kit.fixture.ts'
import { loadDisplacementCode } from '../../modules/displacement/kit.fixture.ts'
import { loggedStages } from '../../blend/blendItems.fixture.ts'

// The displacement's code loaded, as its family loads it: it lends the renderer the tessellation,
// which the image draws from then on (`tessellationArrived`).
await loadDisplacementCode()
// The sorted translucency's family fetched: the list starts its combination through its code
// (`sortedTranslucencyCode`).
await sortedTranslucencyArrived()

/** A scene where each starter of the list has something to start, and the names of what was
 *  started, in order (`… asked` for an ask). */
function aheadScene() {
  const gpu = gatedDevice({ features: ['subgroups'] }),
    rt = settledRt()
  const started: string[] = []
  const stage = loggedStages(started)
  const classes = {
    of: (key: number) => stage(`declared ${key}`),
    imprints: () => ({ of: (key: number) => stage(`imprint ${key}`) }),
    withEmissiveAo: () => classes,
    displaced: (key: number) => stage(`displaced ${key}`),
  }
  /** The lobed program's compile, never landed, on the ledger as the lighting's call puts it there:
   *  the frames wait for it where it is `awaited`, none where it is only to land. */
  const compile = new Promise<void>(() => {})
  const lobed = (held: boolean) => {
    started.push(held ? 'lobed held' : 'lobed')
    track(gpu.device, compile, held, 'lobed')
    return compile
  }
  Object.assign(rt.gpu, {
    device: gpu.device,
    // The lobed lit program, still in flight: the entry starts it (`startLobedProgram`).
    deferred: { landing: () => lobed(false), awaited: () => lobed(true) },
    reflection: { front: { wanted: true }, settings: () => ({ frontLayer: true }) },
    temporal: { startReduced: () => void started.push('taa reduced') },
    translucency: { reduced: {} },
  })
  Object.assign(rt.vis, {
    // A surface the scene declares, its pages not cut yet: its class 6, drawn displaced as 7.
    shadeCensus: {
      ...census([5]),
      displaced: new Set([4]),
      lobed: true,
      ahead: [6],
      aheadDisplaced: [7],
    },
    shadeClasses: classes,
    blendPipelines: {
      front: (outputs: number) => stage(`front ${outputs}`),
      world: { objectShadow: true },
      objectShadow: stage('object shadow'),
      // The project sorts its translucency (`sortedTranslucentPixels`).
      oit: {},
    },
  })
  rt.vis.materialTable.displaced.count = 1
  Object.assign(rt.bounce, { wanted: true })
  Object.assign(rt.blendState, {
    blendGpu: [{}],
    frontLit: false,
    frontOutputs: 1,
  })
  Object.assign(rt.context, { meshImprints: [{}], tessellation: true })
  return { gpu, rt, started }
}

/** What the list starts in `aheadScene`, the transparents drawn: the front stage started for the
 *  traced reflections' front layer too (`askTraceFrontStage`). */
const EVERY = [
  'imprint 5',
  // The imprints' twin of the class the scene declares ahead of its pages too (#1677).
  'imprint 6',
  'displaced 4',
  'declared 6',
  'displaced 7',
  'lobed',
  'front 1',
  'front 1',
  'object shadow',
  'taa reduced',
]
/** The same, every transparent retired: the trace draws no front layer, its stage not started for it. */
const RETIRED = EVERY.filter((name, at) => name !== 'front 1' || at === EVERY.indexOf(name))

test('a frame entry starts every program the list names, each where the scene reaches it, none held', () => {
  const { gpu, rt, started } = aheadScene()
  startProgramsAhead(rt)
  assert.deepEqual(started, EVERY)
  assert.ok(
    oitCombinePipelines(gpu.device).every((pipeline) => pipeline.pending),
    'the sorted translucency’s combination',
  )
  assert.equal(pipelinesCompiling(gpu.device), false, 'no frame waits for any')
})

test('every transparent retired by a class move, a frame entry still starts the stages they bind, for the move back to find them made, none held', () => {
  const { gpu, rt, started } = aheadScene()
  rt.blendState.retiredItems = rt.blendState.blendGpu.length
  startProgramsAhead(rt)
  assert.deepEqual(started, RETIRED)
  assert.equal(pipelinesCompiling(gpu.device), false, 'no frame waits for any')
})

test('a declared displaced surface has its pipelines started once the tessellation turns on after the opening, its census and classes unchanged', () => {
  const { rt, started } = aheadScene()
  Object.assign(rt.context, { tessellation: false })
  startProgramsAhead(rt)
  assert.equal(started.includes('displaced 7'), false, 'no tessellation, no displaced pipeline')
  Object.assign(rt.context, { tessellation: true })
  started.length = 0
  startProgramsAhead(rt)
  assert.equal(started.includes('displaced 7'), true, 'started as the tessellation turns on')
})
