// What the transparent pass asks at a frame's entry follows the items it draws (`drawnBlendItems`):
// with every item a class move retired, no scope is widened and no frame held for a program no item
// draws with, as in a session that never held a blend — the program of the frame's lights and the
// stages ahead of the pass are started, no frame waiting, for the move back to find them made —;
// with one drawn, the frame waits for it, and for the sorted translucency's buffers. The programs
// stay compiled for the responsiveness of the retired items, which the move back draws. The counts
// the pass publishes are those of the items it draws.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { askBlendReach } from './askReach.ts'
import { pipelinesCompiling, programsAsked, track } from '../lighting/deferred/compileLedger.ts'
import { transparentCounts } from '../frame/backend/state/transparentCounts.ts'
import { programsResponsive, wantsResponsive } from '../frame/prepare/responsiveTarget.ts'
import { startFrontStages } from './frontPass.ts'
import { startObjectShadowStage } from './objectShadow/objectShadowDraw.ts'
import {
  askOit,
  disposeOit,
  oitBuffersAwaited,
  oitCombinePipelines,
} from '../modules/sortedTranslucency/kit.fixture.ts'
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import { loggedStages } from './blendItems.fixture.ts'

test('every item retired, a new light key holds no frame and widens no scope, its program started for the move back; drawn, the frame waits for it', () => {
  const { device } = fakeDevice()
  const reached: object[] = []
  // The program of the new key, compiling for as long as the test runs.
  const compiling = new Promise<void>(() => {})
  // Drawn, the same program swapped in (`compiledOrSwapped`): before the first image, asked with
  // the frames waiting for it.
  const swapped = {
    ready: false,
    pending: true,
    label: 'blend lit program',
    prepare: () => compiling,
    ask: () => track(device, compiling, true, 'blend lit program'),
    start: () => undefined,
  }
  const blendPipelines = {
    reach: (next: object) => void reached.push({ ...next }),
    litAwaited: () => compiling,
    litSwapped: () => swapped,
  }
  const rt = {
    run: { gate: { resourcesChanged: () => undefined } },
    vis: { blendPipelines },
    blendState: {
      blendGpu: [{}],
      retiredItems: 1,
      ...{ refracts: false, chromatic: false, filtersDisplay: false, lobed: false },
      ...{ responsive: false, planModes: [] },
    },
    gpu: { device },
    lights: { store: { unlit: true } },
    context: {},
  } as unknown as WebgpuPagesRuntime
  const asked = programsAsked(device)
  askBlendReach(rt)
  assert.equal(pipelinesCompiling(device), false, 'no frame held for a program nothing draws with')
  assert.equal(programsAsked(device), asked + 1, 'its compile started')
  assert.deepEqual(reached, [], 'no scope widened')
  rt.blendState.retiredItems = 0
  askBlendReach(rt)
  assert.equal(pipelinesCompiling(device), true, 'drawn: the frame waits for the program')
  assert.equal(reached.length, 1, 'and the scope follows the frame')
})

test('every item retired, a frame entry asks no sorted translucency buffer, no frame waiting on the device; one drawn, it asks them', async () => {
  const { device } = fakeDevice()
  for (const pipeline of oitCombinePipelines(device)) await pipeline.prepare()
  // The view's buffers are held under its key (`viewKey`).
  const gpu = { translucency: { extent: [64, 32] }, viewKey: {} }
  const rt = {
    // The project's switch on (`sortedTranslucentPixels`), read at each image: the programs sort.
    context: { sortedTranslucentPixels: true },
    run: { gate: { resourcesChanged: () => undefined } },
    vis: { blendPipelines: { oit: {} } },
    blendState: { blendGpu: [{}], retiredItems: 1 },
    gpu,
    diag: { engineDiagnostic: () => {} },
  } as unknown as WebgpuPagesRuntime
  askOit(rt, device)
  assert.equal(oitBuffersAwaited(rt.gpu), undefined, 'none asked for a pass that draws nothing')
  rt.blendState.retiredItems = 0
  askOit(rt, device)
  const asked = oitBuffersAwaited(rt.gpu)
  assert.ok(asked, 'one drawn: asked, the frame waiting for them')
  await asked
  disposeOit(device, rt.gpu)
})

test('the pass counts the surfaces it draws, none a class move retired', () => {
  const items = [{}, {}, {}]
  const counts = transparentCounts({
    blendState: { blendGpu: items, visibleBlend: items, retiredItems: 2 },
    run: { blendFrustumRejected: 0, blendDrawCalls: 1, blendSubmittedTriangles: 3 },
  } as unknown as WebgpuPagesRuntime)
  assert.deepEqual([counts.candidates, counts.visibleMeshes], [1, 1])
  assert.equal(
    transparentCounts({ blendState: { blendGpu: [], retiredItems: 0 }, run: {} } as never),
    counts,
    'one record refilled at each read, none made',
  )
})

test('every item retired, the stages ahead of the pass are started for the move back and no responsive target is written, the programs compiled for it; one drawn again, the target is', () => {
  const started: string[] = []
  const stage = loggedStages(started)
  const blendPipelines = {
    front: () => stage('front'),
    water: undefined,
    world: { objectShadow: true },
    objectShadow: stage('object shadow'),
  }
  const rt = {
    gpu: {
      reflection: { front: { wanted: true }, settings: () => ({ frontLayer: true }) },
      temporalLevel: 'max',
    },
    vis: { blendPipelines },
    blendState: {
      blendGpu: [{}],
      retiredItems: 1,
      ...{ frontLit: false, frontOutputs: 1, waterItems: [], responsive: true },
    },
    context: {},
    setup: { translucentShadow: { quality: 0 } },
  } as unknown as WebgpuPagesRuntime
  const ahead = () => {
    startFrontStages(rt)
    startObjectShadowStage(rt)
  }
  ahead()
  assert.deepEqual(started, ['front', 'object shadow'], 'started for the move back')
  assert.equal(wantsResponsive(rt), false, 'no responsive target cleared each image')
  assert.equal(programsResponsive(rt), true, 'the programs compiled for the marks of the move back')
  rt.blendState.retiredItems = 0
  ahead()
  assert.deepEqual(started, ['front', 'object shadow', 'front', 'object shadow'])
  assert.equal(wantsResponsive(rt), true)
})
