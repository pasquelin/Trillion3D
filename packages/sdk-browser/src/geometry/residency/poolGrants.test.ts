import { MIB } from '../../../../math/src/constants.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import { geometryPoolFor } from '../../session/memory/pools.ts'
import { texturePoolFor } from './memoryBudgets.ts'
import { laneCounts, poolEncoding } from '../../materials/texture/blockFormats.ts'
import { noTails } from '../../materials/texture/noTails.fixture.ts'
import { poolLayerBytes, TILES_PER_LAYER } from '../../materials/texture/tiles.ts'
import { createPageBuffer } from '../pages/pool/resize.ts'
import {
  budgetBeside,
  geometryProbe,
  grantedGeometryPool,
  grantedTexturePool,
  textureProbe,
} from './poolGrants.ts'

/** A device that refuses, as out of memory, every buffer or texture past `limit` bytes. */
function refusingDevice(limit: number) {
  const bytes = ({ size }: GPUBufferDescriptor | GPUTextureDescriptor) => {
    if (typeof size === 'number') return size
    const { width, height = 1, depthOrArrayLayers = 1 } = size as GPUExtent3DDict
    return width * height * depthOrArrayLayers * 4
  }
  const gpu = fakeDevice({
    limits: {},
    refuse: (descriptor) => (bytes(descriptor) > limit ? 'oom' : undefined),
  })
  const made = () =>
    [...gpu.buffers, ...gpu.textures].map((resource) => ({
      bytes: bytes(resource as GPUBufferDescriptor | GPUTextureDescriptor),
      destroyed: gpu.destroyed.includes(resource),
    }))
  return { ...gpu, made }
}

const diagnostics = () => {
  const seen: Array<Record<string, unknown>> = []
  return {
    seen,
    diagnose: (_phase: string, _message: string, context: Record<string, unknown>) =>
      void seen.push(context),
  }
}

const geometry = (budgetBytes: number) =>
  geometryPoolFor({ budgetBytes, pageBytes: 8, uniquePages: 100, rootPages: 2 })

test('a geometry pool the device refuses is drawn at half its bytes until granted, and said', async () => {
  const { device, made, scopes } = refusingDevice(200)
  const { seen, diagnose } = diagnostics()
  // The pool itself, as a session's prepare makes it (`../../frame/prepare/cache.ts`).
  const pool = (drawn: { allocatedBytes: number }) => createPageBuffer(device, drawn.allocatedBytes)
  const granted = await grantedGeometryPool(device, 800, geometry, diagnose, pool)
  // The scene's 800 bytes, then 400, 200 and 100 bytes of streaming slots, each beside the root
  // cover's 16: 800 → 416 → 216 → 112 bytes, the first three refused, the fourth granted.
  assert.equal(granted?.pool.allocatedBytes, 112)
  assert.deepEqual(
    made().map((entry) => [entry.bytes, entry.destroyed]),
    [
      [800, true],
      [416, true],
      [216, true],
      [112, false],
    ],
    'what the device refused is released; what it granted is kept, allocated once',
  )
  assert.equal(scopes.length, 0, 'every scope opened is closed')
  assert.deepEqual(seen, [
    { kind: 'warning', pool: 'geometry', requestedBytes: 800, grantedBytes: 112, clamp: null },
  ])
})

// A probe stands for a pool a resize lays out after it (`../../frame/io/memory.ts`): it asks the
// device the same halvings, and lets go of each allocation as it is made, the one granted too — no
// frame is drawn beside a probe while the device answers.
test('a probe the device refuses is drawn at half its bytes until granted, every allocation let go', async () => {
  const { device, made, scopes } = refusingDevice(200)
  const { diagnose } = diagnostics()
  const granted = await grantedGeometryPool(device, 800, geometry, diagnose, geometryProbe(device))
  assert.equal(granted?.pool.allocatedBytes, 112)
  assert.deepEqual(
    made().map((entry) => [entry.bytes, entry.destroyed]),
    [
      [800, true],
      [416, true],
      [216, true],
      [112, true],
    ],
    'each probe let go, the one granted too',
  )
  assert.equal(scopes.length, 0, 'every scope opened is closed')
})

test('a budget pays first for the bytes held beside its pool, and a refusal halves the pool alone', async () => {
  // The pages of the scene: 2,848 bytes, beside 48 bytes of vertex buffers.
  const rule = (budgetBytes: number) =>
    geometryPoolFor({ budgetBytes, pageBytes: 2848, uniquePages: 276, rootPages: 4 })
  // The streaming slots are what the budget pays for: the root cover's four are beside them.
  for (const budget of [393_048, 393_024, 300_001, 4 * 2848 + 48]) {
    const drawn = rule(budgetBeside(budget, 48).bytes)
    assert.ok(drawn.allocatedBytes - 4 * 2848 + 48 <= budget, `${budget}`)
    assert.equal(drawn.slots, 4 + Math.floor((budget - 48) / 2848))
  }
  // Held past the budget: drawn from one byte, the pool holds its root cover alone, by name.
  const raised = rule(budgetBeside(100, 400).bytes)
  assert.deepEqual([raised.slots, raised.clamp], [4, 'root-cover'])
  const { device } = refusingDevice(200)
  const small = (budgetBytes: number) =>
    geometryPoolFor({ budgetBytes, pageBytes: 8, uniquePages: 100, rootPages: 2 })
  const { bytes } = budgetBeside(1200, 400)
  const probe = geometryProbe(device)
  const granted = await grantedGeometryPool(device, bytes, small, diagnostics().diagnose, probe)
  // 800 → 416 → 216 → 112 bytes of slots, beside the 400 held: not straight down to the root cover.
  assert.deepEqual([granted?.pool.allocatedBytes, granted?.pool.clamp], [112, null])
})

test('a pool granted at once is drawn as asked and says nothing', async () => {
  const { device } = refusingDevice(Infinity)
  const { seen, diagnose } = diagnostics()
  const probe = geometryProbe(device)
  const granted = await grantedGeometryPool(device, 800, geometry, diagnose, probe)
  assert.equal(granted?.pool.allocatedBytes, 800)
  assert.deepEqual(seen, [])
})

test('a pool refused even at its floor is not drawn: the caller keeps what it holds', async () => {
  const { device } = refusingDevice(8)
  const { seen, diagnose } = diagnostics()
  // Two root pages of 8 bytes: the floor is 16 bytes, which the device refuses.
  const probe = geometryProbe(device)
  assert.equal(await grantedGeometryPool(device, 800, geometry, diagnose, probe), undefined)
  assert.deepEqual(seen.at(-1), {
    kind: 'warning',
    pool: 'geometry',
    requestedBytes: 800,
    grantedBytes: null,
  })
})

test('a texture pool the device refuses is drawn with fewer layers, down to one per lane', async () => {
  const encoding = poolEncoding(undefined)
  const lanes = { ...laneCounts(), lossless: 20_000 }
  const poolFor = (bytes: number) =>
    texturePoolFor(bytes, undefined, { color: lanes, data: lanes }, encoding.texelBytes, noTails)
  const asked = poolFor(512 * MIB)
  const layerBytes = asked.allocatedBytes / (2 * asked.layers.color.lossless)
  // Room for two layers per atlas, not for what the budget asked.
  const { device } = refusingDevice(2 * layerBytes)
  const { seen, diagnose } = diagnostics()
  const probe = textureProbe(device, encoding)
  const pool = (await grantedTexturePool(device, 512 * MIB, { poolFor }, diagnose, probe))?.pool
  assert.ok(pool && pool.layers.color.lossless <= 2 && pool.layers.color.lossless >= 1)
  assert.ok(pool.allocatedBytes < asked.allocatedBytes)
  assert.equal(seen[0].pool, 'texture')
  assert.equal(seen[0].grantedBytes, pool.allocatedBytes)
})

// Behaviour: the floor is where half the bytes draws no smaller pool, not a clamp name: one
// atlas held at its tails' floor (`minimum`) leaves the other to shrink until the device grants it.
test('a texture atlas at its floor lets the other shrink until the device grants the pool', async () => {
  const encoding = poolEncoding('bc7'),
    layer = poolLayerBytes(4)
  const demand = {
    color: { ...laneCounts(), lossless: 5000 },
    data: { ...laneCounts(), rgba: 20_000 },
  }
  const tails = { ...noTails, color: { ...laneCounts(), lossless: 2 * TILES_PER_LAYER + 1 } }
  const poolFor = (bytes: number) =>
    texturePoolFor(bytes, undefined, demand, encoding.texelBytes, tails)
  const budget = 2 * 3 * layer - 2
  assert.deepEqual([poolFor(budget).clamp, poolFor(budget).layers.data.rgba], ['minimum', 11])
  // Each texture is counted at four bytes a texel: the colour floor's three layers pass, the data
  // atlas only once drawn under three layers.
  const { device } = refusingDevice(3 * layer)
  const { seen, diagnose } = diagnostics()
  const granted = await grantedTexturePool(
    device,
    budget,
    { poolFor },
    diagnose,
    textureProbe(device, encoding),
  )
  assert.ok(granted, 'granted, not refused at the colour floor')
  assert.equal(granted.pool.layers.color.lossless, 3, 'the tails kept')
  assert.ok(granted.pool.layers.data.rgba < 3)
  assert.equal(seen[0].grantedBytes, granted.pool.allocatedBytes)
})

// A pool drawn again is probed beside the one in place, both live a moment: under a budget whose
// room holds the new pool's bytes beside the old one no longer — a pool shrunk for the frame's
// sake, the room just taken —, the budget refuses the probe. That refusal is the pool change's
// alone: the session goes on, and the pool in place stays, never halved for a budget that refused
// no device memory.
test('a probe the budget refuses beside the pool in place keeps that pool and refuses no session', async () => {
  const gpu = fakeDevice({ limits: {} })
  const ledger = installGpuDeviceLedger(gpu.device, { limit: () => 1000 })
  gpu.device.createBuffer({
    label: 'Trillion3D geometry page cache',
    size: 800,
    usage: GPUBufferUsage.STORAGE,
  })
  const { seen, diagnose } = diagnostics()
  const granted = await grantedGeometryPool(
    gpu.device,
    400,
    geometry,
    diagnose,
    geometryProbe(gpu.device),
  )
  assert.equal(granted, undefined, 'no pool granted: the one in place stays')
  assert.equal(ledger.refusal, undefined, 'the session is not refused')
  assert.equal(gpu.buffers.length, 1, 'no smaller probe: the budget, not the device, refused')
  assert.deepEqual(seen, [])
})
