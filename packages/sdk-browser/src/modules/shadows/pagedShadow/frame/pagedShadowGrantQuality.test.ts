// The shadow set follows the quality and the settings that remake it: freed, kept or made again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createSceneLightStore } from '../../../../../../sdk-core/src/scene/light/store.ts'
import { SUN } from '../../../../../../sdk-core/src/scene/light/shadow/lightShadow.fixture.ts'
import { installGpuGlobals } from '../../../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import {
  SHADOW_LIMITS,
  camera,
  disposeQuadRun,
  quadScene,
} from '../../../../frame/backend/testScenes.fixture.ts'
import { webgpuPagesEngine } from '../../../../frame/backend/pages.ts'
import { createTextureCaches } from '../../../../materials/texture/textureCaches.ts'
import { createPageCache } from '../../../../geometry/streaming/pageCache.ts'
import { POOL } from './pagedShadowGrant.fixture.ts'
import type { ActiveGpuMemory } from '../../../../session/memory/activeMemory.ts'

function quadRun(settings: Record<string, unknown>) {
  const gpu = fakeDevice({ ...BACKEND, limits: SHADOW_LIMITS })
  const sceneLights = createSceneLightStore()
  sceneLights.add(SUN)
  const fixture = quadScene()
  const context: Record<string, unknown> = {
    ...{ textureCaches: createTextureCaches(createPageCache()), ...fixture },
    ...{ gpuDevice: gpu.device, maxResidentPages: 2, viewport: [32, 32] as [number, number] },
    // A small pool: the set is made, freed and made again, each time in the fake device's memory.
    ...{ sceneLights, shadowMaxPoolPages: 512, ...settings },
  }
  const backend = webgpuPagesEngine(context as unknown as Parameters<typeof webgpuPagesEngine>[0])
  const pools = () => gpu.buffers.filter((buffer) => buffer.label?.startsWith(POOL)).length
  const freed = () => gpu.destroyed.filter((made) => made.label?.startsWith(POOL)).length
  const frame = async () => {
    backend.render(camera())
    await backend.flush()
    return backend.metrics().shadowPagedMapLights
  }
  return { gpu, sceneLights, fixture, context, backend, pools, freed, frame }
}

/** The sun's shadow set of a quality that toggles 3 -> 0 -> 5, with `mode` for what quality 0 does
 *  with the set held (`shadowDynamicDeallocationMode`). */
async function toggleQuality(mode: number) {
  installGpuGlobals()
  const { fixture, context, backend, pools, freed, frame } = quadRun({
    shadowQuality: 0,
    shadowDynamicDeallocationMode: mode,
  })
  try {
    await backend.prepare()
    assert.equal(await frame(), null, 'quality 0: the sun takes no map')
    assert.equal(pools(), 0, 'and no pool is made')
    context.shadowQuality = 3
    assert.ok(await frame(), 'quality 3: the sun casts')
    const made = pools()
    assert.ok(made > 0, 'a pool is made for it')
    context.shadowQuality = 0
    // Freed (mode 1): no set, no count. Kept (0 and 2): the set counts no light.
    assert.equal(await frame(), mode === 1 ? null : 0, 'back to 0: no map')
    const freedAtZero = freed()
    context.shadowQuality = 5
    assert.ok(await frame(), 'quality 5: the sun casts again')
    return { made, freedAtZero, alive: pools() - freed() }
  } finally {
    disposeQuadRun(backend, fixture)
  }
}

test('shadowQuality 0 makes no shadow set; mode 1 frees the one held, any level above it shadows the sun again from a set of its own', async () => {
  const { made, freedAtZero, alive } = await toggleQuality(1)
  assert.equal(freedAtZero, made, 'every pool made is freed, the one held with its cache')
  assert.equal(alive, 1, 'one pool alive: a new one, the first not reused')
})

test('shadowQuality 0 under mode 0 or 2 keeps the set held, and the sun casts again from it', async () => {
  for (const mode of [0, 2]) {
    const { made, freedAtZero, alive } = await toggleQuality(mode)
    assert.equal(freedAtZero, 0, `mode ${mode}: no pool freed at quality 0`)
    assert.equal(alive, made, `mode ${mode}: the pools made are the ones alive, none made again`)
  }
})

test('shadowCache and shadowUseReceiverMaskLocal change the set the sun is drawn from: another is made, the first freed with its cache', async () => {
  installGpuGlobals()
  for (const [setting, value] of [
    ['shadowCache', false],
    ['shadowUseReceiverMaskLocal', true],
  ] as const) {
    const { fixture, context, backend, pools, freed, frame } = quadRun({ shadowQuality: 3 })
    try {
      await backend.prepare()
      assert.ok(await frame(), `${setting}: the sun casts`)
      const made = pools()
      assert.ok((await frame()) && pools() === made && freed() === 0, 'the set is kept as it is')
      context[setting] = value
      assert.ok(await frame(), `${setting} ${value}: the sun casts`)
      assert.equal(freed(), made, 'the first set is freed whole')
      assert.equal(pools() - freed(), made, 'and another made')
    } finally {
      disposeQuadRun(backend, fixture)
    }
  }
})

test('a set made again under a budget that holds one set but not two is granted whole and draws the sun that frame', async () => {
  installGpuGlobals()
  const MIB = 2 ** 20
  // The session's ceiling, none until the sun's first set is made.
  const ceiling: { bytes?: number } = {}
  const admitGpuMemory = Object.assign(
    (active: ActiveGpuMemory) => ({
      geometryPoolBytes: active.geometryMinimum + 2 * MIB,
      texturePoolBytes: active.textureMinimum + 64 * MIB,
    }),
    { limit: () => ceiling.bytes },
  )
  const { gpu, fixture, context, backend, pools, freed, frame } = quadRun({
    shadowQuality: 3,
    admitGpuMemory,
  })
  /** The bytes of the pools alive, each slice's. */
  const livePools = () =>
    gpu.buffers
      .filter((buffer) => buffer.label?.startsWith(POOL) && !gpu.destroyed.includes(buffer))
      .map((buffer) => buffer.size)
  try {
    await backend.prepare()
    assert.ok(await frame(), 'the sun casts')
    assert.ok(await frame())
    const made = pools()
    const first = livePools()
    const pool = first.reduce((sum, bytes) => sum + bytes, 0)
    // What the session holds and a quarter of the pool: one set, never a second pool beside it.
    ceiling.bytes = backend.metrics().gpuAllocatedBytes! + pool / 4
    assert.ok(await frame(), 'the budget holds the set it has')
    context.shadowCache = false
    assert.ok(await frame(), 'the new set draws the sun the frame it is made')
    assert.equal(freed(), made, 'the first set freed after its submit')
    assert.deepEqual(livePools(), first, 'the new pool as large as the first: none drawn short')
  } finally {
    disposeQuadRun(backend, fixture)
  }
})
