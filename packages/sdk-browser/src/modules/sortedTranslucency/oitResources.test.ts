import test from 'node:test'
import assert from 'node:assert/strict'
import { OIT_RETRY_FRAMES, oitPoolMinimum } from '../../blend/oit/oitLayout.ts'
import { oitBuffersAwaited, type OitBuffers } from './oitResources.ts'
import { PIXELS, SAMPLES, poolBytes, session, started } from './oitResources.fixture.ts'

test('the first buffers are not used before the device grants them, then the layers sort', async () => {
  const s = session(Infinity)
  try {
    // Nothing is held while the first buffers are asked of the device (`started` checks the first image has none).
    const buffers = await started(s)
    assert.equal(buffers.nodes, oitPoolMinimum(PIXELS))
    assert.equal(buffers.samples, SAMPLES)
  } finally {
    s.finish()
  }
})

test('a refused growth is drawn again at half the bytes and keeps what was granted, said once', async () => {
  const s = session(Infinity)
  try {
    const buffers = await started(s)
    const first = buffers.pool
    buffers.own.nodes = 400_000
    // The device grants pools of at most 8 MB: the pool asked for (about 10 MB) is refused, its half granted.
    s.refusing.limit = 8_000_000
    await s.image()
    const grown = await s.image()
    assert.ok(grown && grown.pool !== first)
    assert.ok(grown.nodes > oitPoolMinimum(PIXELS))
    assert.ok(poolBytes(grown.nodes) <= 8_000_000)
    assert.equal(s.warnings.length, 1)
    // The refusal lowered the cap: no more is asked for, and nothing is said again.
    const settled = grown.pool
    for (let frame = 0; frame < 5; frame++) assert.equal((await s.image())?.pool, settled)
    assert.equal(s.warnings.length, 1)
  } finally {
    s.finish()
  }
})

test('a growth the device refuses at every size keeps the old pool, and the session goes on', async () => {
  for (const how of ['oom', 'budget'] as const) {
    const s = session(Infinity, how)
    try {
      const buffers = await started(s)
      const pool = buffers.pool
      buffers.own.nodes = 400_000
      s.refusing.limit = 0
      for (let frame = 0; frame < 6; frame++) {
        const now = await s.image()
        assert.equal(now?.pool, pool, how)
        assert.equal(now?.nodes, oitPoolMinimum(PIXELS))
      }
      assert.equal(s.warnings.length, 1, how)
    } finally {
      s.finish()
    }
  }
})

test('a refusal is lifted after 60 images where the demand has grown, so the pool grows once the device allows it', async () => {
  const s = session(Infinity)
  try {
    const buffers = await started(s)
    buffers.own.nodes = 400_000
    s.refusing.limit = 0
    await s.image()
    assert.equal((await s.image())?.nodes, oitPoolMinimum(PIXELS))
    // The device recovers, the demand has grown past the one refused: the refusal does not last.
    s.refusing.limit = Infinity
    buffers.own.nodes = 800_000
    let now: OitBuffers | undefined
    for (let frame = 0; frame < OIT_RETRY_FRAMES + 4; frame++) now = await s.image()
    assert.ok(now && now.nodes > oitPoolMinimum(PIXELS))
  } finally {
    s.finish()
  }
})

test('a failing ask is a refusal: the asking ends, one warning, the pool in place stays', async () => {
  const s = session(Infinity, 'throw')
  try {
    const buffers = await started(s)
    const pool = buffers.pool
    buffers.own.nodes = 400_000
    s.refusing.limit = 0
    for (let frame = 0; frame < 6; frame++) assert.equal((await s.image())?.pool, pool)
    assert.equal(oitBuffersAwaited(s.owner), undefined)
    assert.equal(s.warnings.length, 1)
  } finally {
    s.finish()
  }
})

test('the first buffers refused at the floor lower the samples, and the sorting comes back after the retry', async () => {
  const s = session(0)
  try {
    assert.equal(await s.image(), undefined)
    for (let frame = 0; frame < 4; frame++) assert.equal(await s.image(), undefined)
    assert.ok(s.warnings.length >= 1)
    s.refusing.limit = Infinity
    let now: OitBuffers | undefined
    for (let frame = 0; frame < OIT_RETRY_FRAMES + 6 && !now; frame++) now = await s.image()
    assert.ok(now, 'the sorting returns after the refusal is lifted')
    assert.ok(now.samples <= SAMPLES)
  } finally {
    s.finish()
  }
})
