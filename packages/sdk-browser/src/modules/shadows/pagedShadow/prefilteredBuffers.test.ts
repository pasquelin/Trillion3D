// The prefiltered distant shadow's buffers (`resources.ts`): made only with a layout that asks them, bound by
// name with the separable pool by the frame's parity.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslSource } from '../../../../../math/src/wgsl/source.fixture.ts'
import { MAPS } from './prefiltered.fixture.ts'
import { device } from './prefilteredBuffers.fixture.ts'
import { pagedShadowResourceBytes } from '../../../lighting/shadows/pagedShadow/layoutBytes.ts'
import {
  PAGED_SHADOW_FILTER_ARGS_INIT,
  PAGED_SHADOW_FILTERABLE_PAGE_BYTES,
  pagedShadowHistoryHeader,
  pagedShadowHistoryLayout,
} from '../../../lighting/shadows/pagedShadow/prefilteredConstants.ts'
import {
  createPagedShadowResources,
  pagedShadowBindGroupEntries,
  pagedShadowBindingsWgsl,
  pagedShadowFrameParity,
  type PagedShadowBindingSpec,
} from '../../../lighting/shadows/pagedShadow/resources.ts'

test('only a layout that asks it makes the pools, the lists, the arguments and the history', () => {
  const off = device()
  const plain = createPagedShadowResources(off.device, MAPS)
  assert.equal(plain.filterable, undefined)
  assert.ok(!off.buffers.some((buffer) => buffer.label?.startsWith('pagedShadow.filterable')))
  const fake = device()
  const res = createPagedShadowResources(fake.device, { ...MAPS, prefilteredDistant: true })
  const { filterable } = res
  assert.ok(filterable)
  const sizeOf = (label: string) =>
    fake.buffers.find((buffer) => buffer.label === `pagedShadow.${label}`)!.size
  const pool = 256 * PAGED_SHADOW_FILTERABLE_PAGE_BYTES
  assert.deepEqual(['filterableSeparate0', 'filterableSeparate1', 'filterableMerged'].map(sizeOf), [
    pool,
    pool,
    pool,
  ])
  assert.ok(
    !fake.buffers.some((buffer) => buffer.label === 'pagedShadow.filterableTemp'),
    'the merged pool is the temporary one',
  )
  assert.notEqual(filterable.separate[0], filterable.separate[1])
  assert.deepEqual([sizeOf('filterableArgs'), sizeOf('filterableArgsInit')], [48, 48])
  assert.equal(sizeOf('filterablePages'), 2 * 256 * 4)
  assert.equal(sizeOf('filterableHistory'), pagedShadowHistoryLayout(res.layout).words * 4)
  assert.equal(filterable.historyValid, false)
  assert.equal(filterable.active, false)
  assert.equal(
    res.bytes,
    pagedShadowResourceBytes(res.layout),
    'the bytes counted are the bytes made',
  )
  // The empty form of the arguments, written once to its own buffer; the history's header names its regions.
  const writesTo = (buffer: GPUBuffer) => fake.writes.filter((w) => w.buffer === buffer)
  const [init] = writesTo(filterable.argsInit)
  assert.deepEqual(Array.from(init.data), [...PAGED_SHADOW_FILTER_ARGS_INIT])
  const [header] = writesTo(filterable.history)
  assert.deepEqual(
    Array.from(header.data),
    Array.from(pagedShadowHistoryHeader(pagedShadowHistoryLayout(res.layout), 0)),
  )
  assert.ok(filterable.args.usage & GPUBufferUsage.INDIRECT, 'dispatched from')
})

test('the filtered buffers bind by name, the separable pool by the frame’s parity', () => {
  const fake = device()
  const res = createPagedShadowResources(fake.device, { ...MAPS, prefilteredDistant: true })
  const specs: PagedShadowBindingSpec[] = [
    { resource: 'filterableSeparate', binding: 0, access: 'atomic' },
    { resource: 'filterableSeparate', binding: 1, prev: true },
    { resource: 'filterableMerged', binding: 2 },
    {
      resource: 'filterableMerged',
      binding: 3,
      access: 'atomic',
      name: 'pagedShadowFilterableTemp',
    },
    { resource: 'filterableArgs', binding: 4, access: 'atomic' },
    { resource: 'filterablePages', binding: 5, access: 'read_write' },
    { resource: 'filterableHistory', binding: 6 },
  ]
  const { separate, merged, args, pages, history } = res.filterable!
  const bound = () =>
    pagedShadowBindGroupEntries(res, specs).map(
      (entry) => (entry.resource as GPUBufferBinding).buffer,
    )
  const parity = pagedShadowFrameParity(res)
  assert.deepEqual(bound(), [
    ...[separate[parity], separate[1 - parity], merged, merged],
    ...[args, pages, history],
  ])
  res.swapFrames()
  assert.equal(pagedShadowFrameParity(res), 1 - parity)
  assert.deepEqual(bound().slice(0, 2), [separate[1 - parity], separate[parity]], 'the pools swap')
  const text = wgslSource(pagedShadowBindingsWgsl(1, specs, res.layout))
  for (const line of [
    '@group(1) @binding(0) var<storage,read_write> pagedShadowFilterableSeparate:array<atomic<u32>>;',
    '@group(1) @binding(1) var<storage,read> pagedShadowPrevFilterableSeparate:array<u32>;',
    '@group(1) @binding(3) var<storage,read_write> pagedShadowFilterableTemp:array<atomic<u32>>;',
    'fn pagedShadowFilterableMergedLoad(i:u32)->u32',
    'fn pagedShadowFilterablePagesStore(i:u32,v:u32)',
    'fn pagedShadowFilterableHistoryLoad(i:u32)->u32',
  ])
    assert.ok(text.includes(line), line)
  // A set without them refuses a spec that names them.
  const plain = createPagedShadowResources(device().device, MAPS)
  assert.throws(
    () => pagedShadowBindGroupEntries(plain, specs),
    /without the prefiltered distant shadow/,
  )
})
