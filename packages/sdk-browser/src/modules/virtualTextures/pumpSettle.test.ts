// A tile left waiting for its bytes is asked again until it lands; a pool smaller than the demand settles, what it refuses neither pending nor
// asked again; a pass that heard no feedback verifies nothing (`pump.ts`, `requests.heard`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { pumpOf } from './pump.fixture.ts'
import { hearsEveryPixel, verifyImages } from './barrier/convergeRules.ts'

test('a tile left waiting for its bytes is asked again by the next pass and lands with them, though no feedback names it again', () => {
  let bytesIn = false
  const { pump, landed, wanted, asked } = pumpOf(1, (tx, _, held) =>
    bytesIn ? (held.add(tx), 'served') : 'waiting',
  )
  assert.deepEqual(pump(1), { served: 0, pending: 1 }, 'its read is launched')
  assert.equal(asked.length, 1, 'asked for the next pass')
  // The next feedback names nothing: its speaking pixels missed the tile.
  wanted.from = wanted.to = 0
  assert.deepEqual(pump(2), { served: 0, pending: 1 }, 'still on its way: asked again')
  bytesIn = true
  assert.deepEqual(pump(3), { served: 1, pending: 0 }, 'its bytes came: it lands')
  assert.equal(landed.size, 1)
  assert.equal(asked.length, 0, 'landed: asked no more')
  assert.deepEqual(pump(4), { served: 0, pending: 0 })
})

test('a tile waiting for its bytes is asked again though a pass stops on its budget before its ask: the next pass lands it', () => {
  let bytesIn = false
  const { pump, landed, wanted, asked } = pumpOf(40, (tx, _, held) =>
    tx === 39 && !bytesIn ? 'waiting' : (held.add(tx), 'served'),
  )
  wanted.from = 39
  pump(1)
  assert.equal(asked.length, 1, 'its read launched, asked for the next pass')
  // A burst the feedback names spends the pass's budget before its asks.
  wanted.from = 0
  wanted.to = 33
  bytesIn = true
  assert.deepEqual(
    pump(2),
    { served: 32, pending: 2 },
    'the burst stops the pass: the re-ask not reached is pending',
  )
  assert.ok(!landed.has(39))
  assert.deepEqual(
    asked.map((request) => request.key.tx),
    [39],
    'and asked again by the next pass',
  )
  wanted.from = wanted.to = 0
  pump(3)
  assert.ok(landed.has(39), 'its bytes in, it lands though no feedback named it again')
})

test('a pool smaller than the demand settles: what it refuses is neither pending nor asked again, and a still view stops hearing and verifying within a round', () => {
  const room = 10
  const { pump, landed, counters, wanted, asked } = pumpOf(40, (tx, _, held) =>
    held.size < room ? (held.add(tx), 'served') : 'refused',
  )
  const phases = 1
  let rounds = 0
  // Every image's feedback names the 40 tiles again.
  for (; rounds < 64; rounds++) {
    wanted.from = 0
    pump(rounds + 1)
    if (!counters.verifying(verifyImages(phases)) && !hearsEveryPixel(true, counters)) break
  }
  assert.equal(landed.size, room, 'the pool holds what fits')
  assert.equal(counters.pending, 0, 'a refusal waits for nothing')
  assert.equal(asked.length, 0, 'nor is asked again')
  assert.ok(rounds <= verifyImages(phases), `settled after ${rounds} rounds`)
})

test('a pass that heard no feedback is no quiet pass: the verification waits for the images it hears, however late their readback', () => {
  const { pump, counters, requests, wanted } = pumpOf(1)
  pump(1)
  assert.equal(counters.quiet, 0, 'a tile landed')
  requests.heard = false
  for (let frame = 2; frame < 6; frame++) {
    wanted.from = wanted.to
    pump(frame)
  }
  assert.equal(counters.quiet, 0, 'four passes and no feedback back: nothing verified yet')
  requests.heard = true
  pump(6)
  assert.equal(counters.quiet, 1, 'the first feedback heard after the landing')
  // A view whose images publish no feedback — none on its way — waits for nothing.
  requests.heard = false
  requests.awaiting = false
  pump(7)
  assert.equal(counters.quiet, 2, 'no feedback on its way: nothing to wait for')
})

test('a still view whose tile stays on its way, nothing landing, hears every pixel a few images only; a landing hears every pixel again (#1677)', () => {
  let bytesIn = false
  const { pump, counters, wanted } = pumpOf(2, (tx, _, held) =>
    tx === 1 || bytesIn ? (held.add(tx), 'served') : 'waiting',
  )
  pump(1)
  assert.equal(hearsEveryPixel(true, counters), true, 'a tile landed, the other on its way')
  let frame = 2
  for (; frame < 34 && hearsEveryPixel(true, counters); frame++) {
    wanted.from = wanted.to = 0
    pump(frame)
  }
  assert.equal(counters.pending, 1, 'the other tile still on its way')
  assert.ok(
    frame <= 4,
    `a tile on its way and nothing landing: every pixel heard until image ${frame}`,
  )
  for (; frame < 34; frame++) {
    pump(frame)
    assert.equal(
      hearsEveryPixel(true, counters),
      false,
      `image ${frame}: the speaking pixels alone`,
    )
  }
  bytesIn = true
  pump(frame)
  assert.equal(counters.pending, 0, 'its bytes came: it lands')
  assert.equal(hearsEveryPixel(true, counters), true, 'a landing: every pixel heard again')
})
