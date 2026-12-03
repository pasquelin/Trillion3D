// The compute throttle's budgets and the frame it keeps between frames: the most it adds, the bias
// the upload does not let add up, the valid bit of the next-map records and the two frames' turns.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { replayWrites } from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { markWrittenOnGpu } from '../../../gpu/core/writeChanged.ts'
import { PagedShadowCacheManager } from './cacheManager.ts'
import {
  PAGED_SHADOW_NEXT_ID_VALID,
  PAGED_SHADOW_NEXT_KEEPS_PAGES,
  PAGED_SHADOW_PROJECTION_RECORD_BYTES,
} from '../../../lighting/shadows/pagedShadow/constants.ts'
import { uploadProjectionData } from './frameUploads.ts'
import { createPagedShadowFrameState } from './frameState.ts'
import { PagedShadowMapIds } from './mapIds.ts'
import { PAGED_SHADOW_PROJECTION_LEVEL_BIAS_WORD } from '../../../lighting/shadows/pagedShadow/projection/projectionData.ts'
import {
  createPagedShadowResources,
  pagedShadowFrameParity,
  pagedShadowFrameSetHeld,
} from '../../../lighting/shadows/pagedShadow/resources.ts'
import {
  encodePagedShadowThrottle,
  keepPagedShadowThrottle,
  pagedShadowThrottleState,
  type PagedShadowThrottleState,
} from './throttle.ts'
import { pagedShadowThrottled } from '../../../lighting/shadows/pagedShadow/throttleRules.ts'
import { PAGED_SHADOW_THROTTLE_PARAMS, pagedShadowThrottleWords } from './throttleWgsl.ts'
import { pagedShadowFeedbackWords } from '../../../lighting/shadows/pagedShadow/bytes/renderBytes.ts'
import { settings } from './throttle.fixture.ts'

/** The most levels the throttle's kernels are told they may add to a sun's maps and to a local light's,
 *  for `shadows` and a pool bias of `pool`: read from the parameters `encodePagedShadowThrottle` writes. */
function writtenBiases(shadows: ReturnType<typeof settings>, pool: number) {
  const fake = fakeDevice()
  const res = createPagedShadowResources(fake.device, {
    coverMode: 'suns',
    fullMapCapacity: 7,
    poolPages: 256,
  })
  const bytes = 4 * PAGED_SHADOW_THROTTLE_PARAMS.words
  const params = fake.device.createBuffer({
    size: bytes,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  const data = new ArrayBuffer(bytes)
  // The kernels' pipelines, groups and the buffers they name are not read here: stand-ins.
  const buffer = {} as GPUBuffer,
    pipeline = { getBindGroupLayout: () => ({}) } as unknown as GPUComputePipeline
  const held: PagedShadowThrottleState = {
    device: { createBindGroup: () => ({}) } as unknown as GPUDevice,
    ...{ mapSlots: 8, feedbackWords: 0, feedback: [buffer, buffer], throttle: [buffer, buffer] },
    ...{ params, paramU32: new Uint32Array(data), paramF32: new Float32Array(data) },
    ...{ maxBiases: [0, 0], pipelines: { process: pipeline, update: pipeline, clear: pipeline } },
    ...{ prevKept: true, active: true },
    groups: {
      process: pagedShadowFrameSetHeld(),
      update: pagedShadowFrameSetHeld(),
      clearThrottle: pagedShadowFrameSetHeld(),
      clearFeedback: pagedShadowFrameSetHeld(),
    },
  }
  const pass = {
    setPipeline() {},
    setBindGroup() {},
    dispatchWorkgroups() {},
  } as unknown as GPUComputePassEncoder
  const pagedShadow = { res, state: { maps: { shadows }, cache: { pressureBias: pool } } }
  const plan = { nextMapCount: 1, projectionCount: 1 }
  // A session no world opened: its instruments run (`debugViewsDrawn`), the clusters counted only
  // where its shadows ask their table.
  const rt = { context: {} }
  encodePagedShadowThrottle(pass, {
    rt,
    device: fake.device,
    pagedShadow,
    plan,
    throttle: held,
    strength: -1,
  } as never)
  const image = new ArrayBuffer(bytes)
  replayWrites(
    image,
    fake.writes.filter((w) => w.buffer === params),
  )
  const f = new Float32Array(image),
    at = PAGED_SHADOW_THROTTLE_PARAMS.at
  return [f[at.maxBiasDirectional], f[at.maxBiasLocal]]
}

test('a budget above 0 asks the throttle; the most it adds is the lower limit less the pool’s bias', () => {
  assert.equal(pagedShadowThrottled(settings()), false)
  assert.equal(pagedShadowThrottled(settings({ shadowDynamicResolutionLoadBudget: 1 })), true)
  assert.equal(pagedShadowThrottled(settings({ shadowDynamicResolutionTimeBudgetMs: 4 })), true)
  const s = settings({
    shadowDynamicResolutionMaxComputeResolutionLodBiasDirectional: 0.5,
    shadowDynamicResolutionMaxComputeResolutionLodBiasLocal: 1.5,
  })
  assert.deepEqual(writtenBiases(s, 0), [0.5, 1.5], 'the caps under the limit of 2')
  // The directional cap 0.5 is under what the pool left of the limit (1): it takes it all.
  assert.deepEqual(writtenBiases(s, 1), [0, 0.5], 'the pool took 1 of the limit of 2')
  assert.deepEqual(writtenBiases(s, 3), [0, 0], 'the pool took it all')
  assert.deepEqual(writtenBiases(settings(), 0.5), [1.5, 1.5], 'the limit, no cap of their own')
})

// ---- The upload keeps the bias from adding up ---------------------------------------------------

/** A set of a sun's two maps at ids 0 and 1 on a recording device, and the GPU's copy of each of the
 *  projection data buffers the frames take turns in. */
function uploads() {
  const fake = fakeDevice()
  const res = createPagedShadowResources(fake.device, {
    coverMode: 'suns',
    fullMapCapacity: 7,
    poolPages: 256,
  })
  const state = createPagedShadowFrameState(fake.device, res)
  const entry = state.cache.lightEntryFor('sun', 2)
  entry.moveToMapId(0)
  for (const map of entry.mapCaches) map.projectionData.levelBias = 1.25
  const ids = new PagedShadowMapIds().reset()
  const gpu = new Map<GPUBuffer, ArrayBuffer>()
  const bias = (id: number) =>
    (id * PAGED_SHADOW_PROJECTION_RECORD_BYTES) / 4 + PAGED_SHADOW_PROJECTION_LEVEL_BIAS_WORD
  /** One frame over `maps` maps: the upload, what the buffer then holds, then the throttle's kernel
   *  adding `extra` to the maps' bias (marking the buffer), and the frame set swapped. */
  let sent = 0
  const frame = (maps: number, extra: number) => {
    // The maps are of one page, at the ids from 0.
    ids.mapCount = ids.singleCount = maps
    const buffer = res.current.projectionData
    uploadProjectionData(state, ids)
    const image = gpu.get(buffer) ?? new ArrayBuffer(buffer.size)
    gpu.set(buffer, image)
    const mine = fake.writes.filter((w) => w.buffer === buffer)
    sent = mine.length
    replayWrites(image, mine)
    fake.writes.length = 0
    const f = new Float32Array(image)
    const read = [f[bias(0)], f[bias(1)]]
    if (extra) {
      for (let id = 0; id < maps; id++) f[bias(id)] += extra
      markWrittenOnGpu(buffer, (maps * PAGED_SHADOW_PROJECTION_RECORD_BYTES) / 4)
    }
    res.swapFrames()
    return read
  }
  return { frame, res, sent: () => sent }
}

test('the projection data the throttle edited goes up whole once, whatever the frames between', () => {
  const { frame, res } = uploads()
  assert.equal(pagedShadowFrameParity(res), 0)
  const clean = [1.25, 1.25]
  // Frames that add 0.5 on the GPU: each upload puts the setup's bias back before the kernel adds.
  frame(2, 0.5)
  for (let k = 0; k < 4; k++) assert.deepEqual(frame(2, 0.5), clean, `throttled frame ${k}`)
  assert.equal(pagedShadowFrameParity(res), 1, 'the pair took turns')
  // A frame of no map, then the maps back: the buffers it left biased are sent whole before use.
  frame(0, 0)
  assert.deepEqual(frame(2, 0), clean, 'the first frame after the empty one')
  assert.deepEqual(frame(2, 0), clean, 'the second, on the other buffer')
})

test('off, the projection data goes up by what changed alone: a still view sends nothing', () => {
  const { frame, sent } = uploads()
  // Each of the pair's buffers is sent its records once.
  for (let k = 0; k < 2; k++) {
    frame(2, 0)
    assert.ok(sent() > 0, `buffer ${k} is sent its records`)
  }
  for (let k = 0; k < 4; k++) {
    frame(2, 0)
    assert.equal(sent(), 0, `frame ${k}`)
  }
})

test('a previous id that has a next one carries the valid bit, with the pages’ bit when they are kept', () => {
  const cache = new PagedShadowCacheManager()
  const entry = cache.lightEntryFor('spot', 1)
  const flagsOfPrevious = () => {
    // The light held id 3 and is given another: its next-map data lies under 3.
    entry.moveToMapId(3)
    const ids = new PagedShadowMapIds().reset()
    ids.claim(entry, 'light')
    ids.seal()
    cache.commitIds(ids)
    return ids.nextMaps[3].flags
  }
  entry.mapCaches[0].update(entry)
  assert.equal(flagsOfPrevious(), PAGED_SHADOW_NEXT_ID_VALID, 'never rendered: no pages kept')
  entry.markRendered(1)
  entry.mapCaches[0].update(entry)
  assert.equal(flagsOfPrevious(), PAGED_SHADOW_NEXT_ID_VALID | PAGED_SHADOW_NEXT_KEEPS_PAGES)
})

test('the frame that ran the throttle and kept its maps is the next frame’s previous one', () => {
  const res = { throttle: { prevKept: false, active: true } }
  keepPagedShadowThrottle(res, true)
  assert.deepEqual([res.throttle.prevKept, res.throttle.active], [true, false])
  keepPagedShadowThrottle(res, true)
  assert.equal(res.throttle.prevKept, false, 'a frame that ran none: none kept')
  res.throttle.active = true
  keepPagedShadowThrottle(res, false)
  assert.equal(res.throttle.prevKept, false, 'a frame that kept no maps')
})

const throttleMade = (fake: ReturnType<typeof fakeDevice>, mapSlots: number) => {
  const buffer = (words: number) =>
    fake.device.createBuffer({
      size: 4 * words,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    })
  const [feedbackWords, throttleWords] = [
    pagedShadowFeedbackWords(mapSlots),
    pagedShadowThrottleWords(mapSlots),
  ]
  return {
    device: fake.device,
    mapSlots,
    feedback: [buffer(feedbackWords), buffer(feedbackWords)],
    throttle: [buffer(throttleWords), buffer(throttleWords)],
    params: buffer(PAGED_SHADOW_THROTTLE_PARAMS.words),
    prevKept: false,
  } as unknown as PagedShadowThrottleState
}

test('the slots of the throttle growing, the previous frame’s feedback and throttle buffer are copied whole into the new ones', () => {
  const fake = fakeDevice()
  const res = createPagedShadowResources(fake.device, {
    coverMode: 'suns',
    fullMapCapacity: 7,
    poolPages: 256,
  })
  const previous = 1 - pagedShadowFrameParity(res)
  // The set holds the throttle of fewer slots than its layout asks.
  const old = throttleMade(fake, 8)
  old.prevKept = true
  res.throttle = old
  fake.copies.length = 0
  const grown = pagedShadowThrottleState(fake.device, res)
  assert.notEqual(grown, old, 'made again')
  // Only the previous frame's pair goes, a map slot's words at the same place in the new ones.
  const wanted = (key: 'feedback' | 'throttle') => ({
    from: old[key][previous],
    to: grown[key][previous],
    fromOffset: 0,
    toOffset: 0,
    size: old[key][previous].size,
  })
  assert.deepEqual(fake.copies, [wanted('feedback'), wanted('throttle')])
  assert.equal(grown.prevKept, true, 'the previous frame is still the next one’s previous')
})

test('a smaller set of slots carries nothing and the history restarts: a partial copy would be read past its end', () => {
  const fake = fakeDevice()
  const res = createPagedShadowResources(fake.device, {
    coverMode: 'suns',
    fullMapCapacity: 7,
    poolPages: 256,
  })
  // The set holds the throttle of more slots than its layout asks.
  const old = throttleMade(fake, 2 * res.layout.mapSlots)
  old.prevKept = true
  res.throttle = old
  fake.copies.length = 0
  const smaller = pagedShadowThrottleState(fake.device, res)
  assert.notEqual(smaller, old, 'made again')
  assert.deepEqual(fake.copies, [], 'no copy, not even in part')
  assert.equal(smaller.prevKept, false, 'the history restarts')
})
