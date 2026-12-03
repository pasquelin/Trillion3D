// A compiled model's image shown live (`LoadedModel.setImage`): every texture its scene built over
// that image — copies included — is marked live and given the picture, for every placement of the
// record, one loaded later included; given back (`resetImage`), or once the last model of the
// record standing is destroyed, each shows its picture again. An unknown image rejects the promise
// by name, never a throw at the call; where the compile's HLOD actors draw the model far in images
// of their own, the world says so once.
import '../../../wasm/sdkWasm.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Group } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { Texture } from '../../../../../sdk-core/src/world/texture/texture.ts'
import { liveImages, writtenImages } from '../../../materials/texture/liveImages.ts'
import { keepWorldRoots, LoadedModel, placeModel } from './loadedModel.ts'
import { createWorldLink } from '../link.ts'
import type { WorldNotice } from '../scene.ts'
import type { WorldRootsHold } from '../../../geometry/hlod/worldRoots.ts'

/** A stand-in picture of the cook, one per image as its loader decodes one. */
const standIn = () => ({ data: new Uint8Array(4), width: 1, height: 1 })

/** A model of two images: image 0 shown by a texture and its copy for another set, image 1 by one;
 *  what its world was told of its images. */
function model() {
  const [standIn0, standIn1] = [standIn(), standIn()]
  const zero = new Texture(standIn0),
    copy = zero.clone(),
    one = new Texture(standIn1)
  const shown = new Map([
    [zero, 0],
    [copy, 0],
    [one, 1],
  ])
  const first = new LoadedModel({
    base: 'file:///cache/',
    manifestUrl: 'file:///cache/manifest.json',
    metadataUrl: 'file:///cache/clusters.json',
    metadata: { primitives: [], texturePreviews: [{ image: 0 }, { image: 1 }] } as never,
    scene: {
      source: new Group(),
      partitions: [],
      textureCaches: [{ ranks: new Map([[zero, 0]]), shown }],
    } as never,
  })
  const told: (WorldNotice | undefined)[] = []
  first._link = { image: (notice?: WorldNotice) => void told.push(notice) } as never
  return { first, zero, copy, one, standIn0, told }
}

const picture = () => ({ width: 8, height: 4 }) as ImageBitmap

test('an image its model has not rejects the promise by name, as a picture of no pixels does: no throw at the call', async () => {
  const { first, zero } = model()
  const unknown = [first.setImage(2, picture()), first.resetImage(-1)]
  for (const promise of unknown) await assert.rejects(promise, { code: 'UNKNOWN_IMAGE' })
  const caught: unknown[] = []
  await first.setImage(9, picture()).catch((error: unknown) => void caught.push(error))
  assert.equal((caught[0] as { code?: string }).code, 'UNKNOWN_IMAGE', 'caught by its catch')
  for (const empty of [{ width: 0, height: 4 }, { height: 4 }, { width: 4 }, {}])
    await assert.rejects(first.setImage(0, empty as ImageBitmap), { code: 'INVALID_IMAGE' })
  assert.equal(liveImages.has(zero) || writtenImages.has(zero), false, 'nothing marked')
})

test('every texture of the image, its copy included, shows the picture in every placement; given back, its own', async () => {
  const { first, zero, copy, one, standIn0, told } = model()
  const shown = picture()
  const versions = [zero.version, copy.version]
  await first.setImage(0, shown)
  for (const texture of [zero, copy]) {
    assert.equal(liveImages.has(texture) && writtenImages.has(texture), true)
    assert.equal(texture.image, shown)
  }
  assert.ok(zero.version > versions[0] && copy.version > versions[1], 'journaled as a new picture')
  assert.equal(liveImages.has(one), false, 'its other image left')
  assert.deepEqual(told, [undefined], 'its world reads it again, nothing to say')
  // A placement loaded later wears it: its record's textures; given again through it, in place.
  const later = placeModel(first)
  later._link = first._link
  const again = picture()
  await later.setImage(0, again)
  assert.equal(zero.image, again)
  await later.resetImage(0)
  assert.equal(zero.image, standIn0, 'its stand-in again: its slot reads the chain')
  assert.equal(copy.image, standIn0)
  assert.equal(liveImages.has(zero) || liveImages.has(copy), false)
  assert.ok(
    writtenImages.has(zero) && writtenImages.has(copy),
    'its copies in place still followed',
  )
  assert.equal(told.length, 3, 'its world told at each')
  await first.resetImage(1)
  assert.equal(told.length, 3, 'an image not shown live given back is left: nothing told')
})

test('the last model of a record standing destroyed gives its images back; one of two leaves them', async () => {
  const { first, zero, standIn0 } = model()
  const later = placeModel(first)
  await first.setImage(0, picture())
  later.destroy()
  assert.equal(liveImages.has(zero), true, 'one stands: still live')
  first.destroy()
  assert.equal(liveImages.has(zero), false, 'none stands: given back')
  assert.equal(zero.image, standIn0)
  await first.setImage(0, picture())
  assert.equal(liveImages.has(zero), false, 'a record none of whose models stands takes none')
})

test('a model destroyed again stands down once: the placement left standing keeps its images', async () => {
  const { first, zero } = model()
  const later = placeModel(first)
  await later.setImage(0, picture())
  first.destroy()
  assert.throws(() => first.destroy(), { code: 'STALE_SCENE_NODE' })
  assert.equal(liveImages.has(zero), true, 'one still stands: still live')
  const again = picture()
  await later.setImage(0, again)
  assert.equal(zero.image, again, 'given again through it')
  later.destroy()
  assert.equal(liveImages.has(zero), false, 'the last destroyed: given back')
})

test("where the compile's HLOD actors draw the model far in images of their own, the world says so once", async () => {
  const { first, one, told } = model()
  const hold = (surfaces: object[]) => ({ dag: {}, surfaces }) as unknown as WorldRootsHold
  keepWorldRoots(first, [hold([{ map: one }])])
  await first.setImage(1, picture())
  assert.deepEqual(told, [undefined], 'an actor wears image 1: drawn far too')
  await first.setImage(0, picture())
  await first.setImage(0, picture())
  assert.deepEqual(told.slice(1), [
    {
      kind: 'image-override-not-drawn',
      message:
        "image 0 of file:///cache/manifest.json is not drawn where the compile's HLOD actors draw it far: drawn there in their flattened images",
      context: {
        kind: 'warning',
        what: 'image 0 of file:///cache/manifest.json',
        reason: "the compile's HLOD actors draw it far",
      },
    },
    undefined,
  ])
  await first.resetImage(0)
  await first.resetImage(1)
})

test("a world's link says the image's notice and asks a frame, whose texture follow moves the scene", () => {
  const said: unknown[][] = []
  let asked = 0
  const link = createWorldLink({
    ...{ contents: {} as never, lights: {} as never, relight() {}, repicture() {}, schedule() {} },
    ...{ invalidate: () => void asked++, sky() {} },
    notices: { say: (...notice) => void said.push(notice) },
  })
  link.image()
  link.image({ kind: 'k', message: 'm', context: { what: 'w' } })
  assert.equal(asked, 2)
  assert.deepEqual(said, [['k', 'm', { what: 'w' }]])
})
