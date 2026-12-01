// The shadow raster's casters' room on a world denser than one binding holds (#1606). Red before:
// the room was the clusters that may cast within the cut's cap of candidate clusters alone (16 777 216
// by default), whatever a frame found — its candidates asked 4 294 967 296 bytes of a device whose
// largest buffer is 4 294 967 292 and the device was lost on `pagedShadow.render.candidates`, ~12 GiB
// held by the shadow raster's lists —, and the casters' growth doubled past the cap (18.6 M decoded
// clusters, 2.8 GiB). Now every list the room sizes stays within one storage binding of the device,
// the room follows what the frames found, as the cut's list of visible clusters does, grows only
// where the ledger admits it, and only a count past its limit is said as an overflow.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import {
  createCasterPeak,
  followCasterRoom,
  noteCastersFound,
  pagedShadowCasterLimit,
  pagedShadowCasterLimitOf,
  pagedShadowCasterRoom,
} from './casterRoom.ts'
import { ensureCasterFeed } from './casterFeed.ts'
import { pagedShadowCandidateBytes } from '../pagedShadow/bytes/renderBytes.ts'
import { INITIAL_VISIBLE } from '../../../geometry/dag/visible/layout.ts'
import { landPoolFeedback } from '../pagedShadow/feedbackReadback.ts'
import {
  PAGED_SHADOW_FEEDBACK_POOL,
  PAGED_SHADOW_OVERFLOW_VISIBLE_INSTANCES,
} from '../pagedShadow/constants.ts'
import { PagedShadowCacheManager } from '../../../modules/shadows/pagedShadow/cacheManager.ts'
import { PagedShadowOverflowLog } from '../../../modules/shadows/pagedShadow/overflowLog.ts'
import { createPagedShadowViewSettles } from '../../../frame/backend/state/pagedShadowSettle.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'

/** The limits Chrome gave on the machine the device was lost on (Apple M2 Max, Metal). */
const LIMITS = { maxBufferSize: 4294967292, maxStorageBufferBindingSize: 4294967292 }
const DEVICE = { limits: LIMITS as GPUSupportedLimits }

/** A session of `resident` clusters that may cast, the cut's caps its defaults. */
const session = (resident: number) =>
  ({
    layout: { clusters: { casterCount: resident } },
    context: {},
    lights: { casterPeak: createCasterPeak() },
  }) as unknown as Parameters<typeof pagedShadowCasterRoom>[0]

test("a world past one binding's casters holds its limit to what every list sized by it binds", () => {
  const limit = pagedShadowCasterLimitOf(session(2 ** 25), DEVICE)
  assert.equal(
    limit,
    Math.floor(LIMITS.maxStorageBufferBindingSize / 256),
    'the widest list binds whole',
  )
  assert.ok(
    pagedShadowCandidateBytes(limit) <= LIMITS.maxBufferSize,
    `the candidates of ${limit} casters take ${pagedShadowCandidateBytes(limit)} bytes`,
  )
})

test('the limit is the clusters that may cast where the cut and the device hold them', () => {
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

test('a dense world is funded and drawn with the room its frames found, not with every cluster that may cast', () => {
  const rt = session(2 ** 25)
  assert.equal(
    pagedShadowCasterRoom(rt, DEVICE),
    INITIAL_VISIBLE,
    'the first room before any frame',
  )
  const peak = rt.lights.casterPeak
  const limit = pagedShadowCasterLimitOf(rt, DEVICE)
  assert.equal(followCasterRoom(peak, limit, Infinity), false)
  assert.equal(peak.room, INITIAL_VISIBLE)
  // The frames find every cluster that may cast: the room grows to the limit, never past a binding.
  assert.equal(noteCastersFound(peak, 2 ** 25), false, 'past the limit: an overflow, said')
  assert.equal(followCasterRoom(peak, limit, Infinity), true, 'the pages drawn short drawn again')
  assert.equal(peak.room, limit)
  assert.ok(pagedShadowCandidateBytes(peak.room) <= LIMITS.maxBufferSize)
})

test('the room follows what the frames found, a quarter past it, and draws again what they dropped', () => {
  const peak = createCasterPeak()
  const limit = 1 << 22
  followCasterRoom(peak, limit, Infinity)
  assert.equal(peak.room, INITIAL_VISIBLE)
  // A frame found 200 000 casters in a room of 65 536: the room grows to hold them, no overflow said.
  assert.equal(noteCastersFound(peak, 200_000), true)
  assert.equal(followCasterRoom(peak, limit, Infinity), true, 'they missed from the pages drawn')
  assert.equal(peak.room, 262_144)
  assert.equal(followCasterRoom(peak, limit, Infinity), false, 'held: nothing drawn again')
  // Fewer found later: the room never shrinks.
  noteCastersFound(peak, 1000)
  followCasterRoom(peak, limit, Infinity)
  assert.equal(peak.room, 262_144)
})

test('the room grows only where the ledger admits its growth, and the casters past it are said', () => {
  const peak = createCasterPeak()
  followCasterRoom(peak, 1 << 22, Infinity)
  noteCastersFound(peak, 200_000)
  assert.equal(followCasterRoom(peak, 1 << 22, 1 << 20), false, 'one MiB admitted: no growth')
  assert.equal(peak.room, INITIAL_VISIBLE)
  assert.equal(peak.limit, INITIAL_VISIBLE, 'the room held is its limit')
  assert.equal(noteCastersFound(peak, 200_000), false, 'past it: an overflow')
})

test("the casters' overflow is said only past the room's limit", () => {
  const cache = new PagedShadowCacheManager()
  const settles = createPagedShadowViewSettles(() => '')
  /** A frame's readback: the pool half free, the casters' overflow raised, `found` casters found. */
  const readback = (found: number) => {
    const mapped = new ArrayBuffer(20)
    new Uint32Array(mapped).set([
      PAGED_SHADOW_FEEDBACK_POOL,
      cache.poolPages / 2,
      0,
      PAGED_SHADOW_OVERFLOW_VISIBLE_INSTANCES,
      found,
    ])
    return mapped
  }
  const peak = createCasterPeak()
  followCasterRoom(peak, 1 << 20, Infinity)
  const growing = new PagedShadowOverflowLog()
  landPoolFeedback(readback(100_000), 0, cache, growing, settles, '', peak)
  assert.equal(peak.found, 100_000, 'the mark the room follows')
  assert.equal(growing.recent(0), 0, 'a room that grows to it overflows nothing')
  const past = new PagedShadowOverflowLog()
  landPoolFeedback(readback(2 << 20), 0, cache, past, settles, '', peak)
  assert.equal(past.recent(0), PAGED_SHADOW_OVERFLOW_VISIBLE_INSTANCES, 'past the limit: said')
})

test('the plan funds never less than the casters the frames hold, the limit rising, falling, the ledger refusing', () => {
  // The casters' buffers never shrink (`ensureCasterFeed`): the plan, read before each frame and
  // after it, funds at least the room they hold, whatever the limit and the ledger did since.
  for (let seed = 1; seed <= 40; seed++) {
    let state = seed
    const random = (n: number) => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0
      return state % n
    }
    const { device } = fakeDevice()
    const rt = session(1 << 20)
    const layout = (rt as unknown as { layout: { clusters: { casterCount: number } } }).layout
    const peak = rt.lights.casterPeak
    const feeds = { lights: {} } as unknown as WebgpuPagesRuntime
    let held = 0
    for (let frame = 0; frame < 60; frame++) {
      // Streaming brings clusters in or evicts them: the clusters that may cast rise or fall.
      const pick = random(4)
      if (pick === 0) layout.clusters.casterCount = random(4) ? 1 + random(1 << 21) : 0
      else if (pick === 1)
        layout.clusters.casterCount = Math.max(1, layout.clusters.casterCount >> 3)
      const planned = pagedShadowCasterRoom(rt, DEVICE)
      assert.ok(
        planned >= held,
        `seed ${seed}, frame ${frame}: ${planned} planned before, ${held} held`,
      )
      // A frame with no cluster that may cast draws its pages empty, the room as it was
      // (`pagedShadowProject.ts`).
      if (layout.clusters.casterCount > 0) {
        noteCastersFound(peak, random(1 << 21))
        const admits = random(3) ? Infinity : random(1 << 22)
        followCasterRoom(peak, pagedShadowCasterLimitOf(rt, DEVICE), admits)
        held = ensureCasterFeed(feeds, device, peak.room, peak.room).cap
      }
      const after = pagedShadowCasterRoom(rt, DEVICE)
      assert.ok(after >= held, `seed ${seed}, frame ${frame}: ${after} planned after, ${held} held`)
    }
  }
})
