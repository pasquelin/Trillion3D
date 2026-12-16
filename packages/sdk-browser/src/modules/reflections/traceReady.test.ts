// A session's trace is ready once the traced reflections' code is held, its kernels landed and,
// where its settings trace the transparents' front layer over a view that holds transparents, the
// front stage that draws the layer's reflecting surface compiled too (`reflectionsTraceReady`): a
// module turned on after a preparation made with it off finds that stage not compiled, and its
// images stay those of the module off — never a reflection traced behind glass with no covering
// depth — until it lands, started at once, no frame held.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { noteFirstImage } from '../../lighting/deferred/compileLedger.ts'
import { reflectionsTraceReady } from './engine.ts'

/** A front stage compiling, which the test lands: how often it was started. */
function frontStage() {
  let started = 0
  const stage = {
    ready: false,
    pending: false,
    ask() {},
    start: () => void started++,
    prepare: async () => undefined,
  }
  return { stage, started: () => started }
}

/** A session past its first image whose trace's kernels landed, its view holding one transparent,
 *  its settings `context`; the front stages its programs make, the outputs each was asked for. */
function session(context: Record<string, unknown>, stage: object) {
  const { device } = fakeDevice()
  noteFirstImage(device)
  const asked: number[] = []
  const rt = {
    context,
    gpu: { device, reflection: { front: { wanted: true } } },
    vis: {
      reflectionPipelines: {},
      blendPipelines: { front: (outputs: number) => (asked.push(outputs), stage) },
    },
    blendState: { blendGpu: [{}], retiredItems: 0, frontOutputs: 0 },
    run: { gate: { resourcesChanged() {} } },
  } as unknown as WebgpuPagesRuntime
  return { rt, asked }
}

/** The traced reflections' code served and held for the test `t`, and a session of settings `context` over a front stage compiling. */
async function served(t: TestContext, context: Record<string, unknown>) {
  const family = servedFamily('reflections', () => import('./reflectionsCode.ts'))
  t.after(family.restore)
  family.open()
  await family.demand.load()
  const front = frontStage()
  return { front, ...session(context, front.stage) }
}

test('the front layer traced: the trace ready once the front stage of its reflecting surface landed, started at once', async (t) => {
  // The default level traces the front layer (`reflectionFrontLayer`).
  const { front, rt, asked } = await served(t, {})
  assert.equal(reflectionsTraceReady(rt), false, 'the front stage still compiling')
  assert.deepEqual([asked, front.started()], [[1], 1], 'its reflecting surface, started')
  front.stage.ready = true
  assert.equal(reflectionsTraceReady(rt), true, 'ready once it landed')
})

test("the front layer not traced: its stage is none of the trace's", async (t) => {
  const { front, rt, asked } = await served(t, { reflectionFrontLayer: false })
  assert.equal(reflectionsTraceReady(rt), true)
  assert.deepEqual([asked, front.started()], [[], 0])
})
