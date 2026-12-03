// The virtual textures module's word reaches the seat on the texture pages (`SeatOptions.streams`):
// while its world streams nothing, a pass serves no tile and reads no level, and a warm-up asks
// nothing and answers warm — the pages hold all the image will show, so nothing waits for a tile
// that will not come —; the stop lets go of what the seat asked and heard (`rest`); on again, its
// passes serve what a fresh feedback names, as a seat's first.
import test from 'node:test'
import assert from 'node:assert/strict'
import { streamer } from '../../materials/virtual/streamer/streamer.fixture.ts'

/** The streamed texture's slot in the colour atlas, and the pixels a view reads its level 0 at. */
const SLOT = 1,
  FULL = 256

/** A pass budget no copy of the kit spends. */
const UNBOUNDED_MS = 1e9

test('a seat whose world streams nothing serves no tile, reads no level and asks no warm-up; streaming, it asks and serves', async () => {
  let streams = false
  const { textures, copies } = streamer(UNBOUNDED_MS, () => streams)
  assert.equal(textures.warm('color', SLOT, FULL, 1), true, 'nothing more will come: warm')
  assert.deepEqual(textures.pump(1), { served: 0, pending: 0 })
  assert.deepEqual([copies(), textures.reading], [0, false], 'no level read, no tile copied')
  streams = true
  assert.deepEqual(textures.pump(2), { served: 0, pending: 0 }, 'the warm-up off asked nothing')
  assert.equal(textures.warm('color', SLOT, FULL, 3), false, 'on, the tiles missing are asked')
  assert.deepEqual(textures.pump(3), { served: 0, pending: 4 }, 'their levels read')
  await textures.settled()
  textures.warm('color', SLOT, FULL, 4)
  assert.equal(textures.pump(4).served, 4)
  assert.equal(copies(), 4)
})

test('the stop lets go of what the seat asked and heard; on again it serves what a fresh feedback names', async () => {
  let streams = true
  const { textures, feed, copies } = streamer(UNBOUNDED_MS, () => streams)
  await feed()
  assert.deepEqual(textures.pump(1), { served: 0, pending: 5 }, 'the levels asked are read')
  streams = false
  assert.equal(textures.rest(), true, 'it held the tiles left pending')
  assert.deepEqual([textures.counters.pending, textures.counters.pendingCoarse], [0, 0])
  await textures.settled()
  assert.deepEqual(textures.pump(2), { served: 0, pending: 0 })
  assert.equal(copies(), 0, 'nothing copied while off, the levels read landing all the same')
  assert.equal(textures.rest(), false, 'a second stop holds nothing')
  streams = true
  assert.deepEqual(textures.pump(3), { served: 0, pending: 0 }, 'nothing kept from before the stop')
  await feed()
  assert.equal(textures.pump(4).served, 5, 'a fresh feedback served at once, its levels read')
  assert.equal(copies(), 5)
})

test('the stop and the seat’s leaving let go of the working textures it asked for host tiles', (t) => {
  const { textures } = streamer(UNBOUNDED_MS, () => false)
  // The sources answer that the seat held some (`forget`, proven in `scratchSeats.test.ts`).
  const forget = t.mock.method(textures.sources, 'forget', () => true)
  assert.equal(textures.rest(), true, 'held: its working textures let go')
  textures.destroy()
  const by = forget.mock.calls.map(({ arguments: [seat] }) => seat === textures.seat)
  assert.deepEqual(by, [true, true], 'the stop, then the leaving, for this seat')
})

test('a seat at rest reports no pass and starts again verifying what its pixels name, as a new seat', async () => {
  let streams = true
  const { textures, feed } = streamer(UNBOUNDED_MS, () => streams)
  await feed()
  textures.pump(1)
  await textures.settled()
  await feed()
  textures.pump(2)
  for (let frame = 3; frame < 10; frame++) textures.pump(frame)
  const images = 4
  assert.equal(textures.counters.verifying(images), false, 'converged: a still view holds')
  assert.notEqual(textures.counters.lastMs, null, 'its last working pass timed')
  streams = false
  textures.rest()
  assert.equal(textures.metrics().textureUploadMs, null, 'off: no upload reported')
  assert.equal(textures.counters.lastMs, null)
  streams = true
  assert.equal(textures.counters.verifying(images), true, 'on: it verifies again')
  for (let frame = 10; frame < 10 + images; frame++) textures.pump(frame)
  assert.equal(textures.counters.verifying(images), false, 'heard quiet again: it holds')
})

test('a copy of the feedback still on its way at the stop is heard no more at the start', async () => {
  let streams = true
  const { textures, feed, copies } = streamer(UNBOUNDED_MS, () => streams)
  // Copied and submitted, not landed yet: the stop comes first.
  void feed(false)
  streams = false
  textures.rest()
  await textures.settled()
  streams = true
  assert.deepEqual(textures.pump(1), { served: 0, pending: 0 }, 'the copy made before it let go')
  await feed()
  assert.deepEqual(textures.pump(2), { served: 0, pending: 5 }, 'a fresh copy is heard')
  assert.equal(copies(), 0)
})
