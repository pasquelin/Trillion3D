// The surface atlas begun again as a reference's hold starts (`restartSurfaceAtlas`, #1573): which image a page was captured at, and lit
// at, is forgotten, so two drawings light the same pages in the same order; what is compiled and allocated is kept.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { SURFACE_ATLAS_RULES } from '../../../../sdk-core/src/contracts/surfaceAtlasOptions.ts'
import { createSurfaceAtlas } from '../../../../sdk-core/src/lighting/surfaceAtlas/state.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { demandSurfaceAtlas, restartSurfaceAtlas, type SurfaceAtlasFrameState } from './frame.ts'
import { createLandingFollow } from './landingFollow.ts'
import { createSurfaceFeedback } from './feedbackBuffer.ts'
import { createSurfaceLighting } from './lighting/surfaceLighting.ts'
import { NO_GATE } from '../deferred/compileLedger.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

/** A session `arrivals` pages of geometry landed in, no texture drawn. */
const arrived = (arrivals: number) =>
  ({ vis: {}, services: { residency: { arrivals } } }) as never as WebgpuPagesRuntime

test('an atlas begun again holds no page and no light, its textures and its kernels kept', () => {
  const settings = resolveSettings(SURFACE_ATLAS_RULES, {}),
    cache = createSurfaceAtlas(settings),
    told: string[] = []
  const lighting = createSurfaceLighting(),
    fresh = { ...lighting }
  Object.assign(lighting, { begun: true, begunAt: 12, begunFeedback: 5, historyLost: false })
  Object.assign(lighting, { settle: 9, lightSettled: 3, epoch: 4, atlasContent: 7 })
  const atlases = { cleared: true },
    kernels = {}
  const state = {
    ...{ settings, cache, atlases, kernels, lighting, busy: true, imprintsOwedAt: 40 },
    source: { meshImprints: [] },
    tables: { dispose: () => told.push('tables') },
    feedback: { reset: () => told.push('feedback') },
    placements: { dispose: () => told.push('placements') },
    landings: createLandingFollow(),
  }
  // A play that drew too few quiet images since the seventh thing landed still owes it one.
  state.landings.settled(7, false)
  assert.equal(state.landings.waiting, true)
  cache.frame = 41
  restartSurfaceAtlas({ surfaceAtlas: state as unknown as SurfaceAtlasFrameState, ...arrived(7) })
  assert.deepEqual(told.sort(), ['feedback', 'placements', 'tables'])
  assert.notEqual(state.cache, cache)
  assert.equal(state.cache.frame, createSurfaceAtlas(settings).frame, 'its clock at its start')
  state.landings.settled(7, false)
  assert.equal(state.landings.waiting, false, 'the new captures show it: no hold waits for it')
  assert.equal(atlases.cleared, false, 'its textures cleared by the next capture')
  assert.deepEqual([state.atlases, state.kernels], [atlases, kernels], 'neither made again')
  assert.deepEqual({ ...lighting }, { ...fresh, begunAt: undefined, begunFeedback: undefined })
})

test('a session with no atlas has none to begin again', () => {
  restartSurfaceAtlas({ surfaceAtlas: undefined, ...arrived(0) })
})

test('a list the rays wrote for the cache before the restart is dropped as it lands: its imprints are not the new cache’s', async () => {
  const { device } = fakeDevice()
  const feedback = createSurfaceFeedback(device, true),
    settings = resolveSettings(SURFACE_ATLAS_RULES, {}),
    size = [64, 64] as const
  /** An image that reads `cache`: whether its list was copied. */
  const image = async (cache: ReturnType<typeof createSurfaceAtlas>) => {
    const encoder = device.createCommandEncoder()
    const wrote = !!feedback.begin(cache, size, NO_GATE)
    if (wrote) feedback.end(encoder, cache)
    device.queue.submit([encoder.finish()])
    await turns(4)
    return wrote
  }
  const before = createSurfaceAtlas(settings)
  while (!(await image(before)));
  await image(before)
  assert.ok(feedback.take(), 'a list lands for the cache it was taken for')
  feedback.reset()
  const after = createSurfaceAtlas(settings)
  await image(after)
  assert.equal(feedback.take(), undefined, 'the copy the last image left pending')
  await image(after)
  assert.ok(feedback.take(), 'the new cache’s own')
  feedback.dispose()
})

test('the first capture of a reference follows what lands from its first image, as each one after it does', () => {
  const waiting = (reference: object | undefined) => {
    const rt = {
      ...arrived(7),
      context: { reference, meshImprints: [{}] },
      gpu: { device: fakeDevice().device },
      layout: { ranksEpoch: 0 },
      bounce: {},
      run: { gate: NO_GATE },
    } as never as WebgpuPagesRuntime
    demandSurfaceAtlas(rt)
    rt.surfaceAtlas!.landings.settled(7, false)
    return rt.surfaceAtlas!.landings.waiting
  }
  assert.deepEqual([waiting({}), waiting(undefined)], [false, true])
})
