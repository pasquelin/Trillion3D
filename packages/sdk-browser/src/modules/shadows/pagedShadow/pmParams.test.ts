// The page management parameters: the constant `PAGED_SHADOW_PM_PARAMS_BYTES` is the size of the WGSL struct
// `PagedShadowPmParams` the kernels read, and the host writes no word beyond it, in any slot.
import { ComputeRun } from '../../../gpu/core/lazyComputePass.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { written } from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { commandArgs } from '../../../../../../tests/kit/fakeDevice/fakeRenderPass.ts'
import {
  encodePagedShadowPageCarry,
  encodePagedShadowAfterRaster,
  encodePagedShadowPageMapping,
  keepPagedShadowFrame,
} from './pageManagementEncode.ts'
import {
  PAGED_SHADOW_PER_PAGE_BIN_COUNT,
  pagedShadowPmContextBytes,
} from '../../../lighting/shadows/pagedShadow/bytes/passStateBytes.ts'
import {
  PAGED_SHADOW_PM_GROUP_PARAMS,
  PAGED_SHADOW_PM_GROUP_PER_PAGE,
  PAGED_SHADOW_PM_PARAMS_BYTES,
  pagedShadowPoolPageKernels,
} from './poolPagesWgsl.ts'
import { pipelinesSettled } from '../../../lighting/deferred/compileLedger.ts'
import { createPagedShadowResources } from '../../../lighting/shadows/pagedShadow/resources.ts'
import { wgslStructLayout } from '../../../lighting/shadows/pagedShadow/wgslStructLayout.fixture.ts'
import { pagedShadowLayout } from '../../../lighting/shadows/pagedShadow/layout.ts'

const pagedShadowOptions = { coverMode: 'suns' as const, fullMapCapacity: 127, sunMapCapacity: 35 }

/** Every kernel of the pool pages declares the struct: the one text they share. */
const kernelTexts = () =>
  Object.values(
    pagedShadowPoolPageKernels(pagedShadowLayout(pagedShadowOptions), { stats: false }),
  ).map((kernel) => kernel.code)

/** Throws unless the struct of `text` is `PAGED_SHADOW_PM_PARAMS_BYTES` long, 4 bytes a field. */
function assertParamsStruct(text: string) {
  const { size, offsets } = wgslStructLayout(text, 'PagedShadowPmParams')
  assert.equal(size, PAGED_SHADOW_PM_PARAMS_BYTES)
  assert.deepEqual(Object.values(offsets), [0, 4, 8, 12, 16, 20, 24])
}

/** The words each slot's write holds beyond word `words`, from the writes to the parameter buffer
 *  (slots are `slotWords` words apart). Throws when one is not 0. */
function assertWithinWords(
  writes: { offset: number; words: number[] }[],
  words: number,
  slotWords = 64,
) {
  for (const { offset, words: data } of writes)
    data.forEach((word, k) => {
      const inSlot = ((offset >> 2) + k) % slotWords
      if (inSlot >= words) assert.equal(word, 0, `word ${inSlot} of a slot holds ${word}`)
    })
}

test('PAGED_SHADOW_PM_PARAMS_BYTES is the size of the struct the kernels read: 28', () => {
  assert.equal(PAGED_SHADOW_PM_PARAMS_BYTES, 28)
  const texts = kernelTexts()
  assert.ok(texts.length > 0)
  for (const text of texts) assertParamsStruct(text)
})

test('the guard fails when a field is added to the struct, or its size drifts', () => {
  const [text] = kernelTexts()
  assert.throws(() =>
    assertParamsStruct(
      text.replace('struct PagedShadowPmParams{', 'struct PagedShadowPmParams{\n extra:u32,'),
    ),
  )
  assert.throws(() => assertParamsStruct(text.replace('hasPrevFrame:u32,', 'hasPrevFrame:vec2u,')))
})

/** The three encoders run on a device aligning uniform offsets at `alignment`, the cache valid and
 *  not, stats and not, over per-page bins: its records, and each group set with its dynamic offset. */
async function encodeAll(alignment = 256) {
  const fake = fakeDevice({
    limits: {
      maxStorageBuffersPerShaderStage: 10,
      maxStorageBufferBindingSize: 1 << 27,
      minUniformBufferOffsetAlignment: alignment,
    },
  })
  const encoder = fake.device.createCommandEncoder(),
    pass = encoder.beginComputePass(),
    steps = new ComputeRun().begin(encoder)
  const res = createPagedShadowResources(fake.device, { ...pagedShadowOptions, poolPages: 256 })
  const perPageBins = [3, 2, 1, 4].map((count, b) => ({ offset: 2 * b, count }))
  const writes: { offset: number; words: number[] }[] = []
  /** The parameter writes each encoder call made, in call order. */
  const perCall: number[] = []
  const params = () =>
    fake.writes.filter(
      (w) => (w.buffer as unknown as { label: string }).label === 'pagedShadow.pm.params',
    ).length
  const counted = (encode: () => void) => {
    const before = params()
    encode()
    perCall.push(params() - before)
  }
  for (const valid of [false, true])
    for (const stats of [false, true]) {
      res.prevFrameKept = valid
      const frame = {
        device: fake.device,
        mapCount: 5,
        nextMapCount: 7,
        perPageBins,
        options: { stats, lruAllocation: true, fullClears: false, skipDynamicInvalidation: false },
      }
      for (let again = 0; again < 2; again++) {
        counted(() => encodePagedShadowPageCarry(pass, res, frame))
        counted(() => encodePagedShadowPageMapping(steps, res, frame))
        counted(() => encodePagedShadowAfterRaster(steps, res, frame))
        // The pipelines they asked are compiled before the next call.
        await pipelinesSettled(fake.device)
      }
      for (const w of fake.writes.splice(0)) {
        if ((w.buffer as unknown as { label: string }).label !== 'pagedShadow.pm.params') continue
        const d = written(w)
        const bytes = new Uint8Array(d.buffer, d.byteOffset, d.byteLength)
        const copy = bytes.slice(0, bytes.length & ~3)
        writes.push({ offset: w.offset, words: Array.from(new Uint32Array(copy.buffer)) })
      }
    }
  // Each group set, with its dynamic offset.
  const bound = fake.computePasses
    .flatMap(({ commands }) => commandArgs(commands, 'setBindGroup'))
    .map(([group, , offsets]) => ({
      group: group as number,
      offset: (offsets as readonly number[] | undefined)?.[0],
    }))
  return { fake, bound, writes, perCall }
}

/** The parameter buffer's writes over the three encoders, the cache valid and not. */
const parameterWrites = async () => (await encodeAll()).writes

test('the writes to the parameter slots stay within the struct’s 7 words', async () => {
  const writes = await parameterWrites()
  assert.ok(writes.length >= 8, 'every slot is written, cache valid and not')
  assert.ok(
    writes.some(({ words }) => words.some((w) => w !== 0)),
    'the words are the ones read, not an empty buffer',
  )
  assertWithinWords(writes, PAGED_SHADOW_PM_PARAMS_BYTES / 4)
})

test('a device aligning at 512 lays the parameter and per-page slots 512 bytes apart', async () => {
  const { fake, bound, writes } = await encodeAll(512)
  const size = (label: string) => fake.buffers.find((b) => b.label === label)!.size
  assert.equal(size('pagedShadow.pm.params'), 4 * 512)
  assert.equal(size('pagedShadow.pm.perPage'), PAGED_SHADOW_PER_PAGE_BIN_COUNT * 512)
  // What the ledger counts for the context is what it made.
  const made = ['pagedShadow.pm.params', 'pagedShadow.pm.perPage', 'pagedShadow.pm.argsInit'].map(
    size,
  )
  assert.equal(pagedShadowPmContextBytes(fake.device.limits), made[0] + made[1] + made[2])
  const sorted = (values: Iterable<number | undefined>) =>
    [...new Set(values)].sort((a, b) => a! - b!)
  // The mapping's slots from the first, the addresses' slot at its own 512-byte step.
  assert.deepEqual(sorted(writes.map((w) => w.offset)), [0, 3 * 512])
  assertWithinWords(writes, PAGED_SHADOW_PM_PARAMS_BYTES / 4, 128)
  const at = (group: number) => sorted(bound.filter((b) => b.group === group).map((b) => b.offset))
  assert.deepEqual(at(PAGED_SHADOW_PM_GROUP_PARAMS), [0, 512, 1024, 1536])
  assert.deepEqual(at(PAGED_SHADOW_PM_GROUP_PER_PAGE), [0, 512, 1024, 1536])
})

test('at 256 bytes a call writes its parameter slot once, as the whole slot went, and a frame the same nothing', async () => {
  // Develop wrote each call's slot whole: one write. Each context is made for its frame: the
  // first frame writes the carry's and the mapping's slots once, the same frame again nothing.
  const { perCall } = await encodeAll()
  assert.deepEqual(perCall, Array(4).fill([1, 1, 0, 0, 0, 0]).flat())
})

test('the guard fails when a word beyond the struct is written', async () => {
  // Each slot's 7 words — a write sends only those that changed —, spilled 1 word past them.
  const spilled = (await parameterWrites()).map(({ offset }) => {
    const slot = offset & ~255
    return { offset: slot, words: [7, 1, 1, 0, 0, 0, 0, 0, 1] }
  })
  assert.throws(() => assertWithinWords(spilled, 7), /word 8 of a slot holds 1/)
})

test('the slots carry the page allocation, the clears and the invalidations the frame asks', () => {
  const slotOf = (options: {
    lruAllocation: boolean
    fullClears: boolean
    skipDynamicInvalidation: boolean
  }) => {
    const fake = fakeDevice({ limits: { maxStorageBuffersPerShaderStage: 10 } })
    const res = createPagedShadowResources(fake.device, { ...pagedShadowOptions, poolPages: 256 })
    const steps = new ComputeRun().begin(fake.device.createCommandEncoder())
    encodePagedShadowPageMapping(steps, res, { device: fake.device, mapCount: 5, options })
    return Array.from(res.pageManagement!.paramsU32.subarray(0, PAGED_SHADOW_PM_PARAMS_BYTES / 4))
  }
  const on = { lruAllocation: true, fullClears: false, skipDynamicInvalidation: false }
  assert.deepEqual(slotOf(on).slice(2), [1, 0, 0, 0, 0])
  assert.deepEqual(
    slotOf({ ...on, lruAllocation: false, fullClears: true }).slice(2),
    [0, 1, 0, 0, 0],
  )
  assert.deepEqual(slotOf({ ...on, skipDynamicInvalidation: true }).slice(2), [1, 0, 1, 0, 0])
})

// The frame data extraction: a frame with maps becomes the previous one; a frame with none leaves it in
// place, the prefiltered history with it, for the first light that returns; the cache dropped drops
// both.
test('a frame with no map keeps the previous frame, unless the cache is dropped', () => {
  let swaps = 0
  const res = {
    prevFrameKept: true,
    filterable: { historyValid: true },
    layout: { cacheEnabled: true },
    swapFrames: () => swaps++,
  } as unknown as Parameters<typeof keepPagedShadowFrame>[0]
  const state = () => [res.prevFrameKept, res.filterable!.historyValid, swaps]
  keepPagedShadowFrame(res, 'keep')
  assert.deepEqual(state(), [true, true, 0], 'no map: the previous frame and its history stay')
  keepPagedShadowFrame(res, 'swap')
  assert.deepEqual(state(), [true, true, 1], 'maps: the frame becomes the previous')
  keepPagedShadowFrame(res, 'drop')
  assert.deepEqual(state(), [false, false, 1], 'dropped: no previous frame, no history')
})
