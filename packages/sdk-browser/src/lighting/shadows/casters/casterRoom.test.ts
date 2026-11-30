// The shadow raster's casters' room on a world denser than one binding holds (#1606): every list it
// sizes — the candidates (256 bytes each), the casters' list, their decoded clusters, the decode's
// work — stays within one storage binding of the device, and the casters' buffers grow no further
// than the room. Red before: the room was the clusters that may cast within the cut's cap of
// candidate clusters alone (16 777 216 by default), whose candidates asked 4 294 967 296 bytes of a
// device whose largest buffer is 4 294 967 292 — the device was lost on `pagedShadow.render.candidates`
// — and the casters' growth doubled past the cap (18.6 M decoded clusters, 2.8 GiB).
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { pagedShadowCasterLimit, pagedShadowCasterRoom } from './casterRoom.ts'
import { ensureCasterFeed } from './casterFeed.ts'
import { pagedShadowCandidateBytes } from '../pagedShadow/bytes/renderBytes.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'

/** The limits Chrome gave on the machine the device was lost on (Apple M2 Max, Metal). */
const LIMITS = { maxBufferSize: 4294967292, maxStorageBufferBindingSize: 4294967292 }

test("a world past one binding's casters holds its room to what every list sized by it binds", () => {
  const rt = {
    layout: { clusters: { casterCount: 2 ** 25 } },
    context: {},
  } as unknown as Parameters<typeof pagedShadowCasterRoom>[0]
  const room = pagedShadowCasterRoom(rt, { limits: LIMITS as GPUSupportedLimits })
  assert.ok(room > 0)
  assert.ok(
    pagedShadowCandidateBytes(room) <= LIMITS.maxStorageBufferBindingSize,
    `the candidates of ${room} casters take ${pagedShadowCandidateBytes(room)} bytes`,
  )
  assert.equal(
    room,
    Math.floor(LIMITS.maxStorageBufferBindingSize / 256),
    'the widest list binds whole',
  )
})

test('the room is the clusters that may cast where the cut and the device hold them', () => {
  assert.equal(pagedShadowCasterLimit(1000, { candidates: 1 << 24 }, LIMITS), 1000)
  assert.equal(
    pagedShadowCasterLimit(1 << 20, { candidates: 4096 }, LIMITS),
    4096,
    'the cut caps it',
  )
  assert.equal(pagedShadowCasterLimit(0, { candidates: 4096 }, LIMITS), 0, 'none casts: no room')
  // A device of the 128 MiB WebGPU guarantees: 524 288 candidates of 256 bytes.
  assert.equal(
    pagedShadowCasterLimit(
      1 << 24,
      { candidates: 1 << 24 },
      { maxStorageBufferBindingSize: 1 << 27 },
    ),
    1 << 19,
  )
})

test("the casters' buffers grow no further than the room", () => {
  const { device } = fakeDevice()
  const rt = { lights: {} } as unknown as WebgpuPagesRuntime
  const limit = 1500
  ensureCasterFeed(rt, device, 1000, limit)
  const grown = ensureCasterFeed(rt, device, 1400, limit)
  assert.equal(grown.cap, limit, 'twice the held casters, held to the room')
  assert.equal(ensureCasterFeed(rt, device, limit, limit), grown, 'the room held: the same casters')
})
