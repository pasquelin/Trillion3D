// A cube capture a change of the scene reaches is captured again by itself (`CubeCaptures.touched`),
// a face per image: one camera a run, the six faces of one capture before another's, and the cube the
// lighting reads — its colours filtered into its layer, its distances copied into theirs — written
// only once the six faces are drawn, so no image shows a half-made cube. A change that reaches it
// while it is redone has it redone once more after; a change it does not reach, or its own
// brightness, asks nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { touch, untouched } from './reach.ts'
import { changedAt, hall, isFace, madeCaptures, porch, run } from './captureRedo.fixture.ts'

test('a capture a change reaches is drawn again a face per image, its cube read as it was until the six are drawn', async () => {
  const { captures, told, asked, written, image, gpu } = await madeCaptures()
  const writtenBefore = written()
  const filtered = gpu.computePasses.length
  captures.touched(changedAt(2), run.captures)
  for (let face = 0; face < 6; face++) {
    assert.equal(captures.due(run), true, `face ${face} due`)
    await image()
    assert.equal(asked.length, face + 1, 'one run an image')
    assert.equal(asked[face].length, 1, 'one camera a run: one face')
    assert.ok(isFace(asked[face][0], face, [0, 0, 0]), `the hall's face ${face}`)
    if (face < 5) {
      assert.equal(written(), writtenBefore, 'the distances read as they were')
      assert.equal(gpu.computePasses.length, filtered, 'the colours read as they were')
      assert.deepEqual(told.at(-1), 'due', 'the next image asked, a still view too')
    }
  }
  assert.equal(written(), writtenBefore + 1, 'the cube written once, whole')
  assert.ok(gpu.computePasses.length > filtered, 'its colours filtered once whole')
  assert.equal(told.at(-1), 'captured', 'the views drawn with it')
  assert.equal(captures.due(run), false, 'at rest: the porch was not reached')
  captures.dispose((held) => held.destroy())
})

test('a change outside every reach, or the capture’s own brightness, asks no face', async () => {
  const { captures, asked } = await madeCaptures()
  captures.touched(changedAt(40), run.captures)
  assert.equal(captures.due(run), false, 'outside every reach')
  const brighter = { ...run, revision: 2, captures: [{ ...hall, brightness: 3 }, porch] }
  assert.equal(captures.due(brighter), false, 'the records only')
  assert.equal(asked.length, 0)
  captures.dispose((held) => held.destroy())
})

test('the six faces of one capture are drawn before another’s, one face per image in all', async () => {
  const { captures, asked, image } = await madeCaptures()
  const everywhere = untouched()
  touch(everywhere, undefined)
  captures.touched(everywhere, run.captures)
  for (let at = 0; at < 12; at++) await image()
  assert.equal(asked.length, 12)
  assert.ok(asked.every((cameras) => cameras.length === 1))
  asked.forEach(([camera], at) =>
    assert.ok(isFace(camera, at % 6, at < 6 ? [0, 0, 0] : [10, 0, 0]), `run ${at}`),
  )
  assert.equal(captures.due(run), false, 'at rest')
  captures.dispose((held) => held.destroy())
})

test('a capture reached again while it is redone is redone once more after, from its first face', async () => {
  const { captures, asked, written, image } = await madeCaptures()
  const writtenBefore = written()
  captures.touched(changedAt(2), run.captures)
  for (let at = 0; at < 3; at++) await image()
  // The scene changes again halfway: the faces drawn go on, the cube is made whole, then all six again.
  captures.touched(changedAt(-2), run.captures)
  for (let at = 3; at < 6; at++) await image()
  assert.equal(written(), writtenBefore + 1, 'the first redo made whole, never restarted')
  assert.equal(captures.due(run), true, 'asked once more')
  for (let at = 6; at < 12; at++) await image()
  assert.equal(written(), writtenBefore + 2)
  asked.forEach(([camera], at) => assert.ok(isFace(camera, at % 6, [0, 0, 0]), `run ${at}`))
  assert.equal(captures.due(run), false, 'at rest')
  captures.dispose((held) => held.destroy())
})

test('each cube made folds the distances its six faces saw on the GPU and reads back 6 KB, for its sight', async () => {
  const { captures, gpu, image } = await madeCaptures()
  const folds = () =>
    gpu.computePasses.filter((p) => p.label === 'Trillion3D cube capture seen').length
  const reads = () => gpu.copies.filter((c) => c.from.label === 'Trillion3D cube capture seen fold')
  assert.equal(folds(), 2, 'one a capture made whole')
  assert.equal(reads().length, 2)
  captures.touched(changedAt(2), run.captures)
  for (let at = 0; at < 6; at++) await image()
  assert.equal(folds(), 3, 'one more once the redo is whole, none a face')
  assert.equal(reads()[2].size, 6 * 16 * 16 * 4)
  assert.equal(reads()[2].to.label, 'Trillion3D cube capture seen distances')
  assert.equal(new Set(reads().map((c) => c.to)).size, 2, 'one small buffer a layer, used again')
  captures.dispose((held) => held.destroy())
})
