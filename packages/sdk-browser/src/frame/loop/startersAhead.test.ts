// What no frame waits for is started by the one list a frame entry and prepare's end run
// (`startProgramsAhead`), once the asks the first image waits for were issued: each starter of the
// list is reached, in a scene where each has something to start — the cards' classes, the
// displaced classes, the lobed lit program, the front stage, the object shadows' depth stage, the
// sorted translucency's combination, the temporal pass's smaller translucency steps and the water's
// subgroup tile list —, and none holds a frame.
import test from 'node:test'
import assert from 'node:assert/strict'
import { startProgramsAhead } from './framePipelines.ts'
import { census } from './framePipelines.fixture.ts'
import { settledRt } from './hold.fixture.ts'
import { gatedDevice } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { pipelinesCompiling } from '../../lighting/deferred/compileLedger.ts'
import { waterScenePipelines } from '../../blend/water/waterSceneStages.ts'
import { oitCombinePipelines } from '../../blend/oit/oitResources.ts'

test('a frame entry starts every program the list names, each where the scene reaches it, none held', () => {
  const gpu = gatedDevice({ features: ['subgroups'] }),
    rt = settledRt()
  const started: string[] = []
  const stage = (name: string) => ({
    start: () => void started.push(name),
    ask: () => void started.push(`${name} asked`),
  })
  const classes = {
    cards: () => ({ of: (key: number) => stage(`card ${key}`) }),
    withEmissiveAo: () => classes,
    displaced: (key: number) => stage(`displaced ${key}`),
  }
  Object.assign(rt.gpu, {
    device: gpu.device,
    // The lobed lit program, still in flight: the entry asks it again (`startLobedProgram`).
    deferred: { awaited: () => (started.push('lobed'), true) },
    reflection: { front: { wanted: true }, settings: () => ({ frontLayer: true }) },
    temporal: { startReduced: () => void started.push('taa reduced') },
    translucency: { reduced: {} },
  })
  Object.assign(rt.vis, {
    shadeCensus: { ...census([5]), displaced: new Set([4]), lobed: true },
    shadeClasses: classes,
    blendPipelines: {
      front: (outputs: number) => stage(`front ${outputs}`),
      world: { objectShadow: true },
      objectShadow: stage('object shadow'),
      water: {},
      // The project sorts its translucency (`oitSortedPixels`).
      oit: {},
    },
  })
  rt.vis.materialTable.displaced.count = 1
  Object.assign(rt.bounce, { wanted: true })
  Object.assign(rt.blendState, {
    blendGpu: [{}],
    waterItems: [{}],
    frontLit: false,
    frontOutputs: 1,
  })
  Object.assign(rt.context, { meshCards: [{}], tessellation: true, singleLayerWaterWaveOps: true })
  startProgramsAhead(rt)
  assert.deepEqual(started, [
    'card 5',
    'displaced 4',
    'lobed',
    'front 1',
    'object shadow',
    'taa reduced',
  ])
  assert.equal(waterScenePipelines(gpu.device).waved()?.pending, true, 'the water’s subgroup list')
  assert.ok(
    oitCombinePipelines(gpu.device).every((pipeline) => pipeline.pending),
    'the sorted translucency’s combination',
  )
  assert.equal(pipelinesCompiling(gpu.device), false, 'no frame waits for any')
})
