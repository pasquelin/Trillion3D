// What the loop tells a reader of its canvas (`imageShown.ts`), on the quad's runtime paced on a
// 120 Hz display (`slot.fixture.ts`): the number of an image held for its slot, in its frame; then
// that number as the image goes on the canvas at its slot, in that tick — an image owed while the
// next frame holds its submit with its own number, not that frame's.
import test from 'node:test'
import assert from 'node:assert/strict'
import { renderWebgpuPages } from '../render/render.ts'
import { awayCamera } from '../backend/drawnQuad.fixture.ts'
import { camera } from '../backend/testScenes.fixture.ts'
import { stampMainImage } from '../prepare/timing.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import type { ViewCamera } from '../../camera/world.ts'
import { holdsImage } from './slot.ts'
import { slottedQuad } from './slot.fixture.ts'
import { hearImagesShown } from './imageShown.ts'

/** The world's frame begun (its image's number stamped, `stampMainImage`), then the main view drawn
 *  from `seen`: the image's number. */
function drawn(rt: WebgpuPagesRuntime, seen: ViewCamera) {
  stampMainImage(rt)
  const image = rt.timing.mainImage
  renderWebgpuPages(rt, seen)
  return image
}

/** The numbers told to a reader of `rt`'s canvas as each image goes there at its slot, and whether
 *  an image is held for it. */
function heard(rt: WebgpuPagesRuntime) {
  const told: number[] = []
  const slots = hearImagesShown(rt.gpu.presenter!.canvas, (image) => void told.push(image))
  return { told, ...slots }
}

test('a paced image is told held for its slot in its frame, then on the canvas at its slot, in that tick', async () => {
  // Paced at five refreshes: drawn at refresh 0, put on the canvas at refresh 4.
  const { rt, tick } = await slottedQuad(4)
  const reader = heard(rt)
  try {
    tick(0, false)
    const image = drawn(rt, awayCamera())
    assert.ok(reader.waits(image), 'held for its slot, said in its frame')
    for (let k = 1; k < 4; k++) tick(k, true)
    assert.deepEqual(reader.told, [], 'not on the canvas before its slot')
    assert.equal(tick(4, true).length, 1, 'put on the canvas at refresh 4')
    assert.deepEqual(reader.told, [image], 'and told then, with its number')
  } finally {
    reader.stop()
  }
})

// A page's frame begun between two ticks whose still view is held numbers an image of its own and
// draws none: the image waiting for its slot is still told with its own number.
test('an image whose slot comes after a frame begun and held between two ticks is told with its own number, not that frame’s', async () => {
  const { rt, tick } = await slottedQuad(4)
  const reader = heard(rt)
  try {
    tick(0, false)
    const image = drawn(rt, awayCamera())
    stampMainImage(rt)
    assert.notEqual(rt.timing.mainImage, image, 'the frame begun since numbers its own')
    for (let k = 1; k < 4; k++) tick(k, true)
    assert.equal(tick(4, true).length, 1, 'put on the canvas at refresh 4')
    assert.deepEqual(reader.told, [image], 'told with its own number')
  } finally {
    reader.stop()
  }
})

test('an image owed while the next frame holds its submit is told with its own number as it goes on the canvas', async () => {
  // Each image on the canvas two ticks after its frame, a frame begun a tick after the one before.
  const { rt, tick } = await slottedQuad(2)
  const reader = heard(rt)
  try {
    tick(0, false)
    const owed = drawn(rt, awayCamera())
    tick(1, false)
    const next = drawn(rt, camera())
    assert.ok(holdsImage(rt), 'the frame drawn at refresh 1 holds its submit')
    assert.notEqual(next, owed)
    assert.ok(reader.waits(next), 'the one drawn last held for its slot too')
    assert.deepEqual(reader.told, [])
    tick(2, true)
    assert.deepEqual(reader.told, [owed], 'the owed image told at refresh 2, not the held frame’s')
    tick(3, true)
    assert.deepEqual(reader.told, [owed, next], 'then the held frame’s at its own slot')
  } finally {
    reader.stop()
  }
})
