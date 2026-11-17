// The page marking is one compute pass (`pagedShadowEncode.ts` opens it): the pool page address update
// first, then the marking's clears, page rects, coarse pages and pixels (`markingPass.ts`), each
// dispatch seeing the writes of those before it — the order the separate passes kept. The tables
// a clear clears in the pages of the maps it walks are cleared in one walk of them
// (`pagedShadowResetPageTableWgsl`): each table at the texels, mips and stride its own kernel cleared, so the
// tables hold what the four clears left.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { replayWrites } from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { createPagedShadowMarking, perPageSlot } from './markingPass.ts'
import {
  PAGED_SHADOW_PER_PAGE_BIN_COUNT,
  pagedShadowMarkingBytes,
} from '../../../lighting/shadows/pagedShadow/bytes/passStateBytes.ts'
import {
  pagedShadowCoarseMarkingWgsl,
  pagedShadowMarkingClears,
  pagedShadowResetPageTableWgsl,
  type PagedShadowClearTarget,
} from '../../../lighting/shadows/pagedShadow/markingWgsl.ts'
import { createPagedShadowResources } from '../../../lighting/shadows/pagedShadow/resources.ts'
import { recordingMarking } from './markingRecorder.fixture.ts'
import { pagedShadowLayout } from '../../../lighting/shadows/pagedShadow/layout.ts'
import { pipelinesSettled } from '../../../lighting/deferred/compileLedger.ts'

const TARGETS: PagedShadowClearTarget[] = [
  'pageRequests',
  'pageTable',
  'pageMarks',
  'receiverCover',
]

/** The text of table n of a clear kernel: its binding, store and mip clear, and its page body,
 *  its own suffix read as `#`. */
function tableOf(code: string, n: number) {
  const declared = code.slice(
    code.indexOf(`@group(0) @binding(${4 + n})`),
    code.indexOf('\n}\n', code.indexOf(`fn pagedShadowClearMip${n}(`)) + 3,
  )
  const body = code
    .split('\n')
    .filter((line) => new RegExp(`pagedShadowClear(Store|Mip)${n}\\(|\\ba${n}=`).test(line))
    .filter((line) => line.startsWith('    '))
    .join('\n')
  const named = (text: string) =>
    text.replace(new RegExp(`(pagedShadowClear(?:Store|Mip|Dest)|\\ba)${n}\\b`, 'g'), '$1#')
  return { declared: named(declared), body: named(body) }
}

test('one walk clears each table as its own kernel did', () => {
  const layout = pagedShadowLayout({ coverMode: 'suns', fullMapCapacity: 63, sunMapCapacity: 18 })
  const fused = pagedShadowResetPageTableWgsl(TARGETS, layout)
  for (const [n, target] of TARGETS.entries()) {
    const own = tableOf(pagedShadowResetPageTableWgsl([target], layout), 0),
      shared = tableOf(fused, n)
    assert.ok(own.body.length > 0, target)
    assert.equal(shared.declared.replace(`binding(${4 + n})`, 'binding(4)'), own.declared, target)
    assert.equal(shared.body, own.body, target)
  }
  // The walk itself, the same for one table or four.
  const walk = (code: string) => code.slice(code.indexOf('@compute'), code.indexOf('let po='))
  assert.equal(walk(fused), walk(pagedShadowResetPageTableWgsl(['pageTable'], layout)))
})

test('the clears in their order, by the maps they walk: every map’s requests, tables and flags, a receiver cover by the maps it holds', () => {
  const at = (coverMode: 'none' | 'suns' | 'all') =>
    pagedShadowMarkingClears(pagedShadowLayout({ coverMode, fullMapCapacity: 7 }))
  const requests = { walk: 'all', targets: ['pageRequests'] },
    tables = { walk: 'all', targets: ['pageTable', 'pageMarks'] }
  const receiver = (walk: string, targets: string[]) => ({ walk, targets })
  assert.deepEqual(at('suns'), {
    requests,
    receiver: receiver('directionalOnly', ['receiverCover']),
    tables,
  })
  assert.deepEqual(at('all'), { requests, receiver: receiver('all', ['receiverCover']), tables })
  assert.deepEqual(at('none'), { requests, receiver: receiver('all', []), tables })
})

test('the marking records into the pass it is given: its clears, rects and coarse pages in order, the raster marks and rects between the clears', async () => {
  const { device, res, marking, steps, passWith } = recordingMarking()
  const pass = passWith({ end: () => void steps.push('end') })
  const bin = { offset: 0, count: 1 },
    none = { offset: 0, count: 0 }
  const frame = {
    mapCount: 1,
    claimed: 1,
    singleMaps: 1,
    perspective: true,
    perPage: {
      ids: new Uint32Array(2),
      all: [bin, none, none, none],
      directionalOnly: [bin, none, none, none],
    },
  }
  marking.encode(pass, frame)
  await pipelinesSettled(device)
  steps.length = 0
  marking.encode(pass, frame)
  const clears = pagedShadowMarkingClears(res.layout)
  assert.deepEqual(steps, [
    ...['pagedShadowClearPageTables', 'dispatch'],
    ...(clears.receiver.targets.length ? ['pagedShadowClearPageTables', 'dispatch'] : []),
    ...['pagedShadowClearRasterMarks', 'dispatch', 'pagedShadowInitPageRects', 'dispatch'],
    ...['pagedShadowClearPageTables', 'dispatch', 'pagedShadowMarkCoarse', 'dispatch'],
  ])
})

test('a device aligning at 512 lays the per-page slots 512 bytes apart', async () => {
  const fake = fakeDevice({
    limits: { maxStorageBufferBindingSize: 1 << 27, minUniformBufferOffsetAlignment: 512 },
  })
  const { device } = fake
  const res = createPagedShadowResources(device, {
    coverMode: 'suns',
    fullMapCapacity: 63,
    poolPages: 256,
  })
  const marking = createPagedShadowMarking(device, res)
  const offsets: number[] = []
  const pass = {
    setPipeline() {},
    setBindGroup: (_group: number, _set: unknown, dynamic?: readonly number[]) =>
      void (dynamic && offsets.push(dynamic[0])),
    dispatchWorkgroups() {},
    end() {},
  } as unknown as GPUComputePassEncoder
  const bins = [3, 2, 1, 4].map((count, b) => ({ offset: 2 * b, count }))
  const frame = {
    mapCount: 1,
    claimed: 1,
    singleMaps: 1,
    perspective: true,
    perPage: { ids: new Uint32Array(20), all: bins, directionalOnly: bins },
  }
  marking.encode(pass, frame)
  await pipelinesSettled(device)
  offsets.length = 0
  marking.encode(pass, frame)
  const perPage = fake.buffers.find((b) => b.label === 'pagedShadow.marking.perPage')!
  const params = fake.buffers.find((b) => b.label === 'pagedShadow.marking.params')!
  assert.equal(perPage.size, 2 * PAGED_SHADOW_PER_PAGE_BIN_COUNT * 512)
  assert.equal(pagedShadowMarkingBytes(device.limits), params.size + perPage.size)
  // Each bin's words open its 512-byte slot: all bins, then the directional-only ones.
  const words = new Uint32Array(perPage.size / 4)
  replayWrites(
    words.buffer,
    fake.writes.filter((w) => w.buffer === (perPage as unknown as GPUBuffer)),
  )
  for (let slot = 0; slot < 2 * PAGED_SHADOW_PER_PAGE_BIN_COUNT; slot++) {
    const bin = bins[slot % PAGED_SHADOW_PER_PAGE_BIN_COUNT]
    assert.deepEqual([words[slot * 128], words[slot * 128 + 1]], [bin.offset, bin.count])
  }
  // The clears bind each bin's slot at its 512-byte step, each in the set of the maps it walks.
  const clears = pagedShadowMarkingClears(res.layout)
  const slotsOf = (step: keyof typeof clears) =>
    Array.from(
      { length: PAGED_SHADOW_PER_PAGE_BIN_COUNT },
      (_, b) => perPageSlot(clears[step].walk === 'directionalOnly', b) * 512,
    )
  assert.deepEqual(offsets, [
    ...slotsOf('requests'),
    ...(clears.receiver.targets.length ? slotsOf('receiver') : []),
    ...slotsOf('tables'),
  ])
})

test('the frame opens the marking pass: the stats cleared before it, the address update first', () => {
  const encode = readFileSync(new URL('./frame/pagedShadowEncode.ts', import.meta.url), 'utf8')
  const at = (text: string) => encode.indexOf(text)
  const order = [
    'encoder.clearBuffer(res.stats)',
    'const marking = steps.pass(MARKING_PASS)',
    'encodePagedShadowPageCarry(marking, res, pmFrame)',
    'pagedShadow.marking.encode(marking, markingFrame)',
    'encodePagedShadowPageMapping(steps, res, pmFrame)',
  ].map(at)
  assert.ok(
    order.every((k, i) => k > 0 && (i === 0 || k > order[i - 1])),
    `${order}`,
  )
})

test("a local map asks its last mip's page where its record says coarse, a distant light always", () => {
  const code = pagedShadowCoarseMarkingWgsl(
    pagedShadowLayout({ coverMode: 'suns', fullMapCapacity: 7 }),
  )
  // The sun's level and the local map are read by the one flag of their records.
  const branch = '}else if(pd.coarseLevel||pd.distant){'
  const local = code.slice(code.indexOf(branch))
  assert.ok(code.includes('if(pd.lightKind==LIGHT_KIND_DIRECTIONAL){'), 'the sun branch')
  assert.ok(local.startsWith(branch), 'the local branch: flagged, or a distant light')
  assert.ok(
    local.includes('pagedShadowTableEntryOf(handle,PAGED_SHADOW_MIPS-1u,vec2u(0u,0u))'),
    'its last mip',
  )
})
