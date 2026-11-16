// The heterogeneous volumes' row of the pass slots wants every image their code would draw in or
// write for (`VOLUMES_SLOT.wanted`, `./wanted.ts`): over every combination of what decides it — a
// volume declared, the module's word, a sparse volumes file, the two switches of the settings —,
// wherever their code, called at each of its points on a runtime that holds everything a pass draws
// with, makes a view's state or asks the file — the start of all it draws, publishes and writes —,
// the row wants the image; so a frame never shows an image the code would draw otherwise. And it
// wants none where no volume is declared or the module is off: such a page fetches no byte of them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createSceneHeterogeneousVolumeStore } from '../../../../sdk-core/src/scene/heterogeneousVolume/store.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { viewKey } from '../../frame/backend/state/viewKey.ts'
import { states } from './liveShadingState.ts'
import { volumeShadowsOn } from './volumeShadowRead.ts'
import { VOLUMES_SLOT } from './engine.ts'
import { passSlot } from './volumesCode.ts'
import { createVolumesGate } from './world/gate.ts'
import { IMAGE_POINTS, SMOKE, pendingReader } from './session.fixture.ts'

/** What decides whether the code draws, each a switch of the combination. */
const DIMENSIONS = ['volume', 'module', 'file', 'switch', 'allowed'] as const
type Dimension = (typeof DIMENSIONS)[number]

/** Every combination of the dimensions, by its name: the dimensions it holds, joined. */
const COMBINATIONS = Array.from({ length: 1 << DIMENSIONS.length }, (_, bits) =>
  DIMENSIONS.filter((_, at) => bits & (1 << at)),
)

/** A runtime holding the combination `has`, and everything a pass of the volumes draws with: a
 *  device, the image's targets and the lights' buffer, so that the combination alone decides. */
function runtimeOf(has: readonly Dimension[], file: ReturnType<typeof pendingReader>) {
  const store = createSceneHeterogeneousVolumeStore()
  if (has.includes('volume')) store.add(SMOKE)
  const gate = createVolumesGate()
  gate.drawn = has.includes('module')
  return {
    context: {
      sceneHeterogeneousVolumes: store,
      sparseVolumesFile: has.includes('file') ? file.reader : undefined,
      volumesGate: gate,
      heterogeneousVolumes: has.includes('switch'),
      heterogeneousVolumesAllowed: has.includes('allowed'),
    },
    gpu: { device: {}, hdrTexture: {}, hdrView: {}, depthView: {} },
    lights: { buffer: {} },
    run: { frame: 0, diagnostic: 'beauty', gate: { resourcesChanged() {} } },
    diag: { diagnosticFailure() {} },
  } as unknown as WebgpuPagesRuntime
}

/** Whether the code, called at each of its points on a runtime of `has`, began to draw: a view's
 *  state made, or the file asked. */
function codeDraws(has: readonly Dimension[]) {
  const file = pendingReader()
  const rt = runtimeOf(has, file)
  const frame = { device: rt.gpu.device, encoder: {}, cam: {} } as never
  for (const point of IMAGE_POINTS) passSlot.encode!(rt, point, frame)
  return states.has(viewKey(rt.gpu)) || file.reads() > 0
}

test('the row wants every image the code draws in, and only where a volume its module draws is declared', () => {
  const drawing = COMBINATIONS.filter(codeDraws)
  assert.ok(drawing.length > 0, 'the code is seen to draw')
  const missed = drawing.filter((has) => !VOLUMES_SLOT.wanted(runtimeOf(has, pendingReader())))
  assert.deepEqual(
    missed.map((has) => has.join('+')),
    [],
  )
  const idle = COMBINATIONS.filter((has) => !has.includes('volume') || !has.includes('module'))
  const fetching = idle.filter((has) => VOLUMES_SLOT.wanted(runtimeOf(has, pendingReader())))
  assert.deepEqual(
    fetching.map((has) => has.join('+')),
    [],
  )
})

test('the lit passes read the volumes’ shadows only where a volume its module draws, read from its file, casts them', () => {
  const file = pendingReader()
  const rt = runtimeOf(DIMENSIONS, file)
  Object.assign(rt.context, { heterogeneousVolumesShadows: true })
  assert.equal(volumeShadowsOn(rt), true)
  rt.context.volumesGate!.drawn = false
  assert.equal(volumeShadowsOn(rt), false, 'the module off: the lit program holds no read of them')
  rt.context.volumesGate!.drawn = true
  Object.assign(rt.context, { sparseVolumesFile: undefined })
  assert.equal(
    volumeShadowsOn(rt),
    false,
    'no sparse volumes file: no volume drawn, no read of them',
  )
})
