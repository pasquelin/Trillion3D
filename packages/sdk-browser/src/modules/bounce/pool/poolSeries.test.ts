// The series of a pool on a fake device (`pool.ts`): inputs that moved with no restart said keep it open from the pass that takes them
// till its statistics are read — never closed on the statistics of a pass before it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createBouncePool } from './pool.ts'
import { POOL_PARAMS, POOL_WORK } from '../../../lighting/bounce/pool/poolLayout.ts'
import { poolParts } from './poolParts.fixture.ts'
import { commitSubmitted, dropSubmitted } from '../../../gpu/core/frameRetire.ts'

/** A pool on a fake device, and one image of it — the marks cleared, the pass, the statistics copied —, submitted. */
async function poolImages() {
  const { device, buffers, submits } = fakeDevice()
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
  let frame = 0
  const encode = () => {
    const encoder = device.createCommandEncoder()
    pool.clear(encoder, ++frame)
    const pass = encoder.beginComputePass()
    pool.dispatch(pass, work, undefined)
    pass.end()
    pool.copy(encoder)
    return encoder
  }
  const draw = () => submit(encode())
  const submit = (encoder: GPUCommandEncoder) => {
    device.queue.submit([encoder.finish()])
    commitSubmitted(encoder)
    pool.submitted()
  }
  const image = async () => {
    draw()
    await pool.settled()
  }
  return { pool, buffers, submits, draw, submit, image, encode }
}

// Mutant: the pass that took the inputs not counted till its statistics are read (`encoded` raising nothing for `inputs`), red.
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

// Mutant: the budget of a rest kept past the image that ended it (`viewDrawn` clearing nothing), red: a great change of the lighting is
// taken a few probes an image.
test('the image that works the probes again encodes nothing: a later full update keeps to no budget', async () => {
  const { pool, image } = await poolImages()
  const view = {}
  for (let k = 0; k < 4; k++) await image()
  pool.viewDrawn(view, false, false)
  pool.discard()
  pool.resume(false)
  assert.equal(pool.full, false, 'the image it is worked again in, whatever asked first')
  pool.discard()
  assert.equal(pool.full, false, 'the maps it made alike')
  pool.viewDrawn(view, false, false)
  assert.equal(pool.full, false, 'no pass took it: still owed within the budget')
  pool.discard()
  assert.equal(pool.full, true, 'another image discards the cache')
  await image()
  pool.viewDrawn(view, false, false)
  pool.resume(false)
  pool.viewDrawn(view, false, false)
  pool.discard()
  assert.equal(pool.full, true, 'nothing was owed: the budget went with its image')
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
  pool.restart()
  assert.equal(pool.working, false, 'nor for a restart')
  pool.freeze(false)
  assert.equal(pool.working, true, 'it runs again: what was asked is due')
  dropSubmitted(encode())
  await image()
  await image()
  pool.inputsMoved()
  dropSubmitted(encode())
  assert.equal(pool.working, true, 'its image dropped: asked again')
  pool.dispose()
})

// Mutants, each red: a view's move told as the world's; a view whose image does not want the pool woken by it.
test('a view that moves keeps itself awake, and no view beside it, nor one that does not want the pool', async () => {
  const { pool, image } = await poolImages()
  const main = {},
    placed = {},
    other = {}
  for (const view of [main, placed]) {
    pool.viewDrawn(view, true, true)
    pool.freeze(false)
    await image()
  }
  pool.viewDrawn(other, true, true)
  const waits = () => [main, placed, other].map(pool.workingFor)
  assert.deepEqual(waits(), [false, false, false], 'the third image wanted none of it')
  pool.viewDrawn(main, true, false)
  pool.freeze(false)
  assert.deepEqual(waits(), [true, false, false])
  pool.inputsMoved()
  assert.deepEqual(waits(), [true, true, false], 'the world')
  pool.dispose()
})

// Mutants: the parameters told of `inputs` alone, red: the probes rest while the atlas settles on what they held; `settling` raising a wait
// or read by `poolWorking`, red: the view is never still, and the atlas, which settles faster on a still one, takes as many more images.
test('inputs that settle by themselves have every pass trace the probes again, and ask no image', async () => {
  const { pool, buffers, image } = await poolImages()
  for (let k = 0; k < 6; k++) await image()
  const params = buffers.find((buffer) => buffer.label?.includes('pool parameters'))!
  /** Whether the parameters last written have the pass trace every probe again. */
  const retraces = () => new Uint32Array(params.data!.buffer)[POOL_PARAMS.at.inputsMoved]
  for (let k = 0; k < 3; k++) {
    pool.inputsSettling()
    const pending = image()
    assert.equal(retraces(), 1, 'traced')
    assert.equal(pool.working, false, 'waited for by none')
    await pending
  }
  await image()
  assert.equal(retraces(), 0, 'settled: at rest')
  pool.dispose()
})

/** The staging buffers of the statistics made so far. */
const staging = <T extends { label?: string }>(buffers: readonly T[]) =>
  buffers.filter((buffer) => buffer.label?.includes('pool statistics readback'))

// Mutants, each red: no copy made once the buffers are back (`tellLast`), the cells opened while all were in flight are never told of;
// a view that waits for the statistics of its last pass, drawn for ever on a card slower than its images.
test('a still view holds though no buffer was free for its last passes, and wakes for the cells they opened with no image more', async () => {
  const { pool, buffers, draw, image } = await poolImages()
  const view = {}
  pool.viewDrawn(view, true, true)
  pool.freeze(false)
  for (let k = 0; k < 2; k++) await image()
  // Images faster than the card: none of their mappings lands between two of them.
  const still = () => {
    pool.viewDrawn(view, false, false)
    pool.freeze(false)
    draw()
  }
  for (let k = 0; k < 8; k++) still()
  assert.equal(pool.workingFor(view), false, 'nothing is owed for the statistics alone')
  const made = staging(buffers).length,
    { reads } = pool.stats
  const work = buffers.find((buffer) => buffer.label?.includes('pool work'))!
  // Only the late copy carries these: a cell given, which holds nothing yet.
  const words = new Uint32Array(work.data!.buffer)
  words[POOL_WORK.given] = words[POOL_WORK.unfilled] = 1
  await pool.settled()
  assert.equal(pool.stats.reads, reads + 4, 'the three in flight, and the last pass')
  assert.equal(pool.workingFor(view), true, 'its cells')
  assert.equal(staging(buffers).length, made, 'no buffer more')
  await pool.settled()
  assert.equal(pool.stats.reads, reads + 4, 'told once')
  pool.dispose()
})

// Mutant: the late copy asked by a read alone (`onSettled`), red: an image held for its slot on the canvas (`frame/loop/slot.ts`) is never told of.
test('a pass submitted once every read is back is told of, though no buffer was free as it was encoded', async () => {
  const { pool, draw, submit, encode } = await poolImages()
  for (let k = 0; k < 3; k++) draw()
  const held = encode()
  await pool.settled()
  const { reads } = pool.stats
  submit(held)
  await pool.settled()
  assert.equal(pool.stats.reads, reads + 1)
  pool.dispose()
})

// Mutant: the late copy made as soon as one buffer is back (`ring.held`), red: images that outrun the card pay a submit more a read.
test('a buffer back while others are in flight is left to the next image', async () => {
  const { pool, buffers, submits, draw } = await poolImages()
  const landings: (() => void)[] = []
  const turn = () => new Promise((read) => setImmediate(read))
  for (let k = 0; k < 3; k++) draw()
  await pool.settled()
  for (const buffer of staging(buffers)) {
    const map = buffer.mapAsync.bind(buffer)
    buffer.mapAsync = async (...range) => {
      await new Promise<void>((land) => landings.push(land))
      return map(...range)
    }
  }
  for (let k = 0; k < 5; k++) draw()
  const sent = submits.length
  for (let k = 0; k < 4; k++) {
    landings.shift()!()
    await turn()
    assert.equal(submits.length, sent + k, 'no submit but the images')
    draw()
  }
  while (landings.length) {
    landings.shift()!()
    await turn()
  }
  assert.equal(submits.length, sent + 4, 'the last image told of itself')
  pool.dispose()
})
