// The capture's descent writes its requests on the frame's path and the streaming reads them on its own:
// `createWebgpuPagesRuntime` hands on a copy of the runtime its services were made over, so the two must key on what
// both hold. A key of either runtime leaves the streaming with no request of a card, and no error.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { MANIFEST_IDENTITY } from '../../session/engine/pagesEngine.fixture.ts'
import { createTextureCaches } from '../../materials/texture/textureCaches.ts'
import { createPageCache } from '../../geometry/streaming/pageCache.ts'
import {
  copiedWords,
  countWord,
  priorityWord,
  SELECTION_HEADER_WORDS,
} from '../../geometry/dag/readoutWords.ts'
import type { ViewReadbacks } from '../../geometry/residency/queueState.ts'
import {
  cardRequestsSubmitted,
  encodeCardRequests,
} from '../../lighting/surfaceCache/capture/cardRequests.ts'
import { createWebgpuPagesRuntime } from './runtime.ts'
import { camera, quadScene, SHADOW_LIMITS } from './testScenes.fixture.ts'

const RANKS = 8

/** A readout that asks for one leaf: `count` pages from `page`, at priority word 7. */
function readout(device: GPUDevice, page: number, count: number) {
  const out = device.createBuffer({
    label: 'out',
    size: 4 * copiedWords(RANKS),
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
  })
  const words = new Uint32Array((out as unknown as { data: Uint8Array }).data.buffer)
  words[0] = 1
  words[SELECTION_HEADER_WORDS] = page
  words[priorityWord(RANKS)] = 7
  words[countWord(RANKS)] = count
  return out
}

test('what a card asks for reaches the streaming through the runtime the frame draws with', async (t) => {
  installGpuGlobals()
  const device = fakeDevice().device as unknown as GPUDevice
  const scene = quadScene()
  const rt = createWebgpuPagesRuntime({
    textureCaches: createTextureCaches(createPageCache()),
    ...scene,
    metadata: { ...scene.metadata, ...MANIFEST_IDENTITY },
    camera: camera(),
    shadowLimits: SHADOW_LIMITS,
  } as unknown as Parameters<typeof createWebgpuPagesRuntime>[0])
  const encoder = device.createCommandEncoder()
  encodeCardRequests(rt.run, device, encoder, readout(device, 77, 2), RANKS)
  device.queue.submit([encoder.finish()])
  cardRequestsSubmitted(rt.run)
  await new Promise((done) => setTimeout(done, 0))
  const asked: ViewReadbacks[] = []
  t.mock.method(rt.services.residency, 'queueCuts', (readbacks: ViewReadbacks) => {
    asked.push(readbacks)
  })
  rt.services.queueCutResidency()
  assert.deepEqual(
    asked[0]!.cuts.map((cut) => cut.result.requests.pages[0]),
    [77],
  )
})
