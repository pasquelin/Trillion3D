// The series of a pool on a fake device (`pool.ts`): inputs that moved with no restart said keep it open from the pass that takes them
// till its statistics are read — never closed on the statistics of a pass before it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createBounceCascades } from '../../../../../sdk-core/src/bounce/cascades.ts'
import { createBouncePool } from './pool.ts'
import { commitSubmitted, dropSubmitted } from '../../../gpu/core/frameRetire.ts'

/** A pool on a fake device, and one image of it — the marks cleared, the pass, the statistics copied —, submitted. */
async function poolImages() {
  const { device } = fakeDevice()
  const parts = {
    grid: device.createBuffer({
      size: 256,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.STORAGE,
    }),
    published: device
      .createTexture({
        size: [8, 8],
        format: 'rgba32float',
        usage: GPUTextureUsage.STORAGE_BINDING,
      })
      .createView(),
    queue: device.createBuffer({ size: 256, usage: GPUBufferUsage.STORAGE }),
    surfaceMarks: false,
    adaptive: false,
  }
  const cascades = { ...createBounceCascades([0, 0, 0, 10, 10, 10]), probes: 64 }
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
  // Asked, and encoded in the same image (`followProbeInputs`, before the bounce's pass): asked alone opens nothing — a frozen cache
  // never encodes what it is asked.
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
