// The series of a pool on a fake device (`pool.ts`): inputs that moved with no restart said keep it open from the pass that takes them
// till its statistics are read — never closed on the statistics of a pass before it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createBouncePool } from './pool.ts'
import { poolParts } from './poolParts.fixture.ts'
import { commitSubmitted, dropSubmitted } from '../../../gpu/core/frameRetire.ts'

/** A pool on a fake device, and one image of it — the marks cleared, the pass, the statistics copied —, submitted. */
async function poolImages() {
  const { device } = fakeDevice()
  const { parts, cascades } = poolParts(device, false)
  const pool = await createBouncePool(device, cascades, parts)
  const work = {
    probesPerFrame: 8,
    queueProbes: 8,
    keepFrames: 4,
    markDownsample: 1,
    interpolateDownsample: 1,
    downsampleSq: 0,
    supersampleSq: 0,
    translucent: undefined,
  }
  /** The pool's pass encoded, its encoder not settled yet. */
  const encode = () => {
    const encoder = device.createCommandEncoder()
    pool.clear(encoder)
    const pass = encoder.beginComputePass()
    pool.dispatch(pass, work, undefined)
    pass.end()
    pool.copy(encoder)
    return encoder
  }
  const image = async () => {
    const encoder = encode()
    device.queue.submit([encoder.finish()])
    commitSubmitted(encoder)
    pool.submitted()
    await pool.settled()
  }
  return { pool, image, encode }
}

// Mutant: the pass that took the inputs not counted till its statistics are read (`restartRead` set for a restart alone), red.
test('inputs that moved keep the series open till the statistics of their pass are read', async () => {
  const { pool, image } = await poolImages()
  for (let k = 0; k < 4; k++) await image()
  pool.inputsMoved()
  const pending = image()
  assert.equal(pool.working, true, 'encoded, its statistics not read yet: open')
  await pending
  pool.dispose()
})

// Mutant: the pool's changes settled by no encoder (`clear` registering nothing), red: the full update a dropped encoder took is never
// asked again, and one a submitted encoder took is asked again at the next drop.
test('what a pass took is asked again where its encoder is dropped, never once it is submitted', async () => {
  const { pool, image, encode } = await poolImages()
  assert.equal(pool.full, true, 'the first pass: a full update')
  dropSubmitted(encode())
  assert.equal(pool.full, true, 'dropped: asked again')
  await image()
  assert.equal(pool.full, false, 'submitted: taken')
  dropSubmitted(encode())
  assert.equal(pool.full, false, 'a later drop asks nothing a submitted pass took')
  pool.dispose()
})

// Mutant: `asked.inputs` left out of `poolWorking`, red on the drop: a view held after an image that never ran keeps the old light.
test('inputs asked and not encoded keep the series open, but for a frozen cache, which will encode none', async () => {
  const { pool, image, encode } = await poolImages()
  for (let k = 0; k < 4; k++) await image()
  assert.equal(pool.working, false)
  pool.inputsMoved()
  assert.equal(pool.working, true, 'asked')
  pool.freeze(true)
  assert.equal(pool.working, false, 'frozen')
  pool.freeze(false)
  dropSubmitted(encode())
  await image()
  await image()
  pool.inputsMoved()
  dropSubmitted(encode())
  assert.equal(pool.working, true, 'its image dropped: asked again')
  pool.dispose()
})

// Mutant: a view's move told as the world's (`viewDrawn` calling `worldChanged`), red: the view held beside it is drawn for nothing.
test('a view that moves keeps itself awake, and no view beside it', async () => {
  const { pool, image } = await poolImages()
  const main = {},
    placed = {}
  pool.viewDrawn(main, true, true)
  await image()
  await image()
  assert.equal(pool.working, false)
  pool.viewDrawn(main, true, false)
  assert.deepEqual([pool.workingFor(main), pool.workingFor(placed)], [true, false])
  pool.inputsMoved()
  assert.deepEqual([pool.workingFor(main), pool.workingFor(placed)], [true, true], 'the world')
  pool.dispose()
})
