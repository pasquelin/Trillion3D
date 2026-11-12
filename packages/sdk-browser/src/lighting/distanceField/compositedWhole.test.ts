// The distance fields' update says whether the image composited a clipmap of the global field whole
// — a fill, which the image's cut ends its part after (`../../frame/render/imageCut.ts`) —: its first
// composite does, an image that stands still or only scrolls the clipmaps does not, though it
// composites the slabs it uncovered. Red at the base: the update answered nothing. Under a debug
// setting that composites whole at each turn every image does, the cut its docs name.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { disposeDistanceFields, encodeDistanceFields } from './frame.ts'
import { rig } from './frameRig.fixture.ts'

/** The labels of the update's passes, the static meshes' and the movable ones'. */
const UPDATE = 'Trillion3D global distance field update'

/** The images of `seen` seen from `eye`, each a frame of its own (the clipmaps take their turn by
 *  it), answering whether it composited the field whole; the images until the field's pipelines are
 *  made answer nothing, so `first` draws until one composites and answers what each said. */
function imagesOf(seen: ReturnType<typeof rig>, eye: number[]) {
  const run = seen.rt.run as { frame: number }
  const cam = { eye } as unknown as EngineCamera
  const image = async () => {
    run.frame++
    const encoder = seen.gpu.device.createCommandEncoder()
    const whole = encodeDistanceFields(seen.rt, seen.gpu.device, encoder, cam, undefined)
    await 0
    return whole
  }
  const first = async () => {
    const answers: boolean[] = []
    while (answers.length < 8 && !answers.includes(true)) answers.push(await image())
    return answers
  }
  return { image, first }
}

test('the field is composited whole by its first composite alone, never by an image that scrolls it', async (t) => {
  const seen = rig(3)
  t.after(() => disposeDistanceFields(seen.rt))
  const eye = [0, 0, 0]
  const { image, first } = imagesOf(seen, eye)
  const updates = () => seen.gpu.computePasses.filter(({ label }) => label?.startsWith(UPDATE))
  assert.equal((await first()).at(-1), true, 'its first composite is whole')
  assert.equal(await image(), false, 'an image that stands still')
  const before = updates().length
  for (let step = 1; step <= 4; step++) {
    eye[0] = step * 40
    assert.equal(await image(), false, `a scroll of ${step * 40} m`)
  }
  assert.ok(updates().length > before, 'the slabs the scrolls uncovered were composited')
})

test('a debug setting that composites the field whole at each turn makes every image a fill, a still one too', async (t) => {
  const seen = rig(3)
  t.after(() => disposeDistanceFields(seen.rt))
  Object.assign(seen.rt.context, { globalDistanceFieldForceFullUpdate: true })
  const { image, first } = imagesOf(seen, [0, 0, 0])
  assert.equal((await first()).at(-1), true, 'its first composite is whole')
  for (let still = 0; still < 3; still++) assert.equal(await image(), true, `still image ${still}`)
})
