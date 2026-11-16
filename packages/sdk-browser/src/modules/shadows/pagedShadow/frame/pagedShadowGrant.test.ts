// A shadow set the device refuses is drawn again at half its bytes, the one rule of every pool
// (`halvings`, `../../../../session/memory/outOfMemory.ts`): the lights keep casting, coarser, where they
// used to read no shadow until they changed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createSceneLightStore } from '../../../../../../sdk-core/src/scene/light/store.ts'
import type { ShadowOptions } from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import { SUN } from '../../../../../../sdk-core/src/scene/light/shadow/lightShadow.fixture.ts'
import { installGpuGlobals } from '../../../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import {
  SHADOW_LIMITS,
  camera,
  disposeQuadRun,
  quadBackend,
} from '../../../../frame/backend/testScenes.fixture.ts'
import { PagedShadowCacheManager } from '../cacheManager.ts'
import { dropEnginePagedShadowCache, type EnginePagedShadow } from './enginePagedShadow.ts'
import { createPagedShadowEngineStats } from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowStats.ts'
import { createPagedShadowViewSettles } from '../../../../frame/backend/state/pagedShadowSettle.ts'
import { createPagedShadowProjectionHold } from './pagedShadowProjectionHold.ts'
import { POOL } from './pagedShadowGrant.fixture.ts'

const MIB = 2 ** 20
/** A device whose binding and buffers hold the largest pool: 512 MiB a slice. */
const ROOMY_LIMITS = {
  ...SHADOW_LIMITS,
  maxBufferSize: 1024 * MIB,
  maxStorageBufferBindingSize: 512 * MIB,
}

test('the device refuses the full shadow set: a halved pool is granted, and the sun casts', async () => {
  installGpuGlobals()
  const gpu = fakeDevice({ ...BACKEND, limits: SHADOW_LIMITS })
  const sceneLights = createSceneLightStore()
  sceneLights.add(SUN)
  const said: string[] = []
  const { fixture, backend } = quadBackend(gpu.device, {
    sceneLights,
    onDiagnostic: (event) => void said.push(event.phase),
  })
  const device = gpu.device as GPUDevice
  const create = device.createBuffer.bind(device)
  const pools: { size: number; refused: boolean }[] = []
  device.createBuffer = (descriptor) => {
    if (descriptor.label?.startsWith(POOL)) {
      // The first set's pool is refused, as a device out of memory would refuse it.
      const refused = pools.length === 0
      pools.push({ size: descriptor.size, refused })
      if (refused) throw new Error('out of memory')
    }
    return create(descriptor)
  }
  try {
    await backend.prepare()
    backend.render(camera())
    await backend.flush()
    assert.ok(pools.length >= 2, 'the refused set is asked again, smaller')
    assert.ok(pools[1].size < pools[0].size, 'at half its bytes or less')
    assert.ok(backend.metrics().shadowPagedMapLights, 'the sun casts')
    assert.ok(said.includes('gpu-out-of-memory'), 'the shrink is said')
  } finally {
    disposeQuadRun(backend, fixture)
  }
})

test('a set the device refuses in its verdict alone is held until it comes, then drawn at half', async () => {
  installGpuGlobals()
  const pools: number[] = []
  const gpu = fakeDevice({
    ...BACKEND,
    limits: SHADOW_LIMITS,
    // The first set's pool is made, and an out-of-memory error left in the scope it is made in.
    refuse: (descriptor) =>
      descriptor.label?.startsWith(POOL) &&
      pools.push((descriptor as GPUBufferDescriptor).size) === 1
        ? 'oom'
        : undefined,
  })
  const sceneLights = createSceneLightStore()
  sceneLights.add(SUN)
  const said: string[] = []
  const { fixture, backend } = quadBackend(gpu.device, {
    sceneLights,
    onDiagnostic: (event) => void said.push(event.phase),
  })
  try {
    await backend.prepare()
    backend.render(camera())
    assert.equal(pools.length, 1, "the frame holds the set at once: the device's verdict is later")
    await backend.flush()
    backend.render(camera())
    await backend.flush()
    assert.ok(pools.length >= 2, 'the refused set is asked again')
    assert.ok(pools[1] < pools[0], 'at half its bytes or less')
    assert.ok(backend.metrics().shadowPagedMapLights, 'the sun casts')
    assert.ok(said.includes('gpu-out-of-memory'), 'the shrink is said')
  } finally {
    disposeQuadRun(backend, fixture)
  }
})

test('the most pool pages the setting names is the pool, rounded up to a whole row of 128 pages', async () => {
  const pool = async (settings: ShadowOptions, limits = ROOMY_LIMITS) => {
    installGpuGlobals()
    const gpu = fakeDevice({ ...BACKEND, limits })
    const sceneLights = createSceneLightStore()
    sceneLights.add(SUN)
    const options = { sceneLights, viewport: [2048, 2048] as [number, number], renderScale: 1 }
    const { fixture, backend } = quadBackend(gpu.device, { ...options, ...settings })
    try {
      await backend.prepare()
      backend.render(camera())
      await backend.flush()
      return gpu.buffers.find((buffer) => buffer.label?.startsWith(POOL))!.size
    } finally {
      disposeQuadRun(backend, fixture)
    }
  }
  const asked = await pool({})
  assert.equal(asked, 256 * MIB, 'the default level: 4096 pages, 256 MiB a slice')
  assert.equal(await pool({ shadowMaxPoolPages: 4096 }), asked, 'the default is the most')
  const capped = await pool({ shadowMaxPoolPages: 512 })
  assert.equal(capped, 32 * MIB, '512 pages')
  assert.equal(await pool({ shadowMaxPoolPages: 700 }), 48 * MIB, '700 reads as 768: six rows')
})

// The pool is the setting's, whatever the view (the reference sizes it from its setting alone): a
// device holds the pages its binding allows, no more.
test('a device whose binding holds fewer pages than the setting names holds the largest pool that fits', async () => {
  installGpuGlobals()
  const sizes: number[] = []
  for (const limits of [SHADOW_LIMITS, ROOMY_LIMITS]) {
    const gpu = fakeDevice({ ...BACKEND, limits })
    const sceneLights = createSceneLightStore()
    sceneLights.add(SUN)
    const options = { sceneLights, viewport: [2048, 2048] as [number, number], renderScale: 1 }
    const { fixture, backend } = quadBackend(gpu.device, {
      ...options,
      shadowMaxPoolPages: 8192,
    })
    try {
      await backend.prepare()
      backend.render(camera())
      await backend.flush()
      sizes.push(gpu.buffers.find((buffer) => buffer.label?.startsWith(POOL))!.size)
      assert.ok(backend.metrics().shadowPagedMapLights, 'the sun casts')
    } finally {
      disposeQuadRun(backend, fixture)
    }
  }
  assert.deepEqual(
    sizes,
    [128 * MIB, 512 * MIB],
    '2048 pages on a 128 MiB binding, the 8192 the setting names beyond',
  )
})

test('a set kept while no light shadows drops its cache, forgets its plan and counts, and a repeat leaves the same state', () => {
  const cache = new PagedShadowCacheManager()
  const entry = cache.lightEntryFor('sun', 1)
  entry.markRendered(5)
  cache.keepFrameForNext({ mapCount: 1, sunBase: 0 })
  const stats = Object.assign(createPagedShadowEngineStats(), {
    ...{ lights: 2, maps: 5, tableBlocks: 1, projectionPasses: 2, freePages: 7 },
    ...{ invalidationThreads: 40, pressureBiasStat: 1, render: {} },
  })
  const settles = createPagedShadowViewSettles(() => ''),
    settle = settles.current
  settle.landedRendered = 2
  const hold = createPagedShadowProjectionHold()
  const mask = {}
  hold.held(mask)
  hold.keep()
  const pagedShadow = {
    stats,
    settles,
    projectionHold: hold,
    state: { cache },
    res: { prevFrameKept: true, occlusion: undefined },
    plan: {},
    renderedStamp: 3,
    pendingBoxes: {},
    pendingDiff: {},
    pendingCastMaps: {},
  }
  assert.ok(hold.held(mask), 'the projection ran from these inputs')
  assert.ok(cache.hasPreviousFrame() && !entry.isInvalidated())
  const dropped = () => ({
    previous: cache.hasPreviousFrame(),
    invalidated: entry.isInvalidated(),
    entries: cache.entries.size,
    kept: pagedShadow.res.prevFrameKept,
    held: hold.held(mask),
    plan: [pagedShadow.plan, pagedShadow.renderedStamp],
    pending: [pagedShadow.pendingBoxes, pagedShadow.pendingDiff, pagedShadow.pendingCastMaps],
    stats: { ...pagedShadow.stats },
  })
  for (const drop of [1, 2]) {
    dropEnginePagedShadowCache(pagedShadow as unknown as EnginePagedShadow, 10 + drop)
    assert.deepEqual(
      dropped(),
      {
        ...{ previous: false, invalidated: true, entries: 1, kept: false, held: false },
        ...{ plan: [undefined, 0], pending: [null, null, null] },
        stats: createPagedShadowEngineStats(),
      },
      `drop ${drop}: the cache dropped, the light drawn uncached, nothing planned, nothing counted`,
    )
    assert.equal(pagedShadow.stats, stats, 'the counts are zeroed in place')
    assert.deepEqual(
      [settle.landedFrame, settle.landedRendered],
      [10 + drop, 0],
      'the idle frame settles it at once',
    )
  }
})
