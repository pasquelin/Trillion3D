// The distance fields' update says whether the image composited a clipmap of the global field whole
// — a fill, which the image's cut ends its part after (`../../frame/render/imageCut.ts`) —: its first
// composite does, an image that stands still or only scrolls the clipmaps does not, though it
// composites the slabs it uncovered. Red at the base: the update answered nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { disposeDistanceFields, encodeDistanceFields } from './frame.ts'
import { rig } from './frameRig.fixture.ts'

/** The labels of the update's passes, the static meshes' and the movable ones'. */
const UPDATE = 'Trillion3D global distance field update'

test('the field is composited whole by its first composite alone, never by an image that scrolls it', async (t) => {
  const seen = rig(3)
  t.after(() => disposeDistanceFields(seen.rt))
  const run = seen.rt.run as { frame: number }
  const eye = [0, 0, 0]
  const cam = { eye } as unknown as EngineCamera
  // Each image a frame of its own: the clipmaps take their turn by it.
  const image = async () => {
    run.frame++
    const encoder = seen.gpu.device.createCommandEncoder()
    const whole = encodeDistanceFields(seen.rt, seen.gpu.device, encoder, cam, undefined)
    await 0
    return whole
  }
  const updates = () => seen.gpu.computePasses.filter(({ label }) => label?.startsWith(UPDATE))
  // The images until the field's pipelines are made answer nothing: the first that composites is whole.
  const answers: boolean[] = []
  while (answers.length < 8 && !answers.includes(true)) answers.push(await image())
  assert.equal(answers.at(-1), true, 'its first composite is whole')
  assert.equal(await image(), false, 'an image that stands still')
  const before = updates().length
  for (let step = 1; step <= 4; step++) {
    eye[0] = step * 40
    assert.equal(await image(), false, `a scroll of ${step * 40} m`)
  }
  assert.ok(updates().length > before, 'the slabs the scrolls uncovered were composited')
})
