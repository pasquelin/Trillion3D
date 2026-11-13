/**
 * WHEN A PACED IMAGE IS ON ITS CANVAS, for what reads the canvas itself (the stats panel's snap,
 * series and record, `../../modules/stats/panel/capture.ts`). A read of a WebGPU canvas — a bitmap
 * made of it, the canvas drawn into another — copies what its texture of the task holds, the one a
 * submit wrote since the task took it (`getCurrentTexture`); a task that took none reads no image of
 * its own — a blank picture in the browser measured. An image the loop holds for its slot
 * (`../render/encoder.ts` `waitsForSlot`) is composed in its frame's task without the canvas and
 * put there a tick or more later (`./slot.ts` `presentAtSlot`, `release`): its frame's hooks ran
 * before, in a task where the canvas holds no texture of it — none, or the image before it, put
 * there first at that tick. So the loop says, of its main view's canvas, which image it holds for
 * its slot (`imageWaits`, in that image's frame) and each one it puts there at its slot, right after
 * the submit that does (`imageShown`), in that task: the canvas holds it then. An image put on the
 * canvas with its frame is told nothing: it is there in its frame's own task. A canvas no one hears
 * costs the loop a look-up an image, nothing kept.
 */

/** What a canvas heard tells: the number of the last image held for its slot on it (`ImageClock`),
 *  -1 before one, and who hears its images put there. */
type Heard = { waits: number; readonly hearers: Set<(image: number) => void> }

const heard = new WeakMap<object, Heard>()

/** `image` (its number in the world) is held for its slot on `canvas`: told in its frame's task. */
export function imageWaits(canvas: object | undefined, image: number) {
  const record = canvas && heard.get(canvas)
  if (record) record.waits = image
}

/** `image`, held for its slot, is on `canvas` now: the submit that put it there made, in this
 *  task. A hearer never throws: it runs in the loop's tick. */
export function imageShown(canvas: object | undefined, image: number) {
  const record = canvas && heard.get(canvas)
  if (record) for (const hear of record.hearers) hear(image)
}

/** Hears the images put on `canvas` at their slot, each told to `hear` with its number in the task
 *  that puts it there, until `stop`; `waits(image)`, asked in the task of `image`'s frame: whether
 *  it is held for its slot — else it went on the canvas with its frame, in that task. */
export function hearImagesShown(canvas: object, hear: (image: number) => void) {
  let record = heard.get(canvas)
  if (!record) heard.set(canvas, (record = { waits: -1, hearers: new Set() }))
  const held = record
  held.hearers.add(hear)
  return {
    waits: (image: number) => held.waits === image,
    stop() {
      held.hearers.delete(hear)
      if (held.hearers.size === 0 && heard.get(canvas) === held) heard.delete(canvas)
    },
  }
}
