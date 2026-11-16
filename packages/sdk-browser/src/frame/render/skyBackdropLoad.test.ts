// A picture that loads is heard where the backdrop sees it load, however its texture came by it — a
// picture given later (`map.image = …`), a clone, a texture made by hand —: its landing writes the
// texture and wakes the view, one that fails is said by name as it lands; one hearing an element,
// gone once it lands; a picture not loading asks nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import { hearPictureLoad } from '../../materials/texture/imageExtent.ts'
import { releaseSkyBackdrop, skyBackdropPending } from '../../modules/sky/frame/skyBackdrop.ts'
import { backdropRuntime, landingImage } from './skyBackdrop.fixture.ts'

/** The kinds of landing a picture element is heard for. */
const LANDINGS = ['load', 'loadeddata', 'error']

test('a picture given later is heard where it is seen loading: its landing wakes the view', () => {
  const { rt, follow } = backdropRuntime()
  const map = new Texture(null)
  const picture = landingImage()
  map.image = picture.image
  for (let frame = 0; frame < 3; frame++) assert.equal(follow({ map }), undefined)
  assert.deepEqual(
    picture.live().map(({ type }) => type),
    LANDINGS,
    'heard once, however often it is seen',
  )
  assert.equal(skyBackdropPending(rt), false, 'no image owed while it loads')
  const before = map.version
  picture.land('load')
  assert.ok(map.version > before, 'its landing is a write, which asks the image')
  assert.equal(picture.live().length, 0, 'nothing heard once it landed')
  follow({ map })
  assert.equal(skyBackdropPending(rt), true, 'drawn on while its picture is built')
  releaseSkyBackdrop(rt)
})

test('a texture made by hand and its clone share one hearing of their element, both written as it lands', () => {
  const { rt, follow } = backdropRuntime()
  const picture = landingImage()
  const original = new Texture(picture.image)
  const copy = original.clone()
  follow({ map: original })
  follow({ map: copy })
  follow({ map: original })
  assert.equal(picture.live().length, LANDINGS.length, 'one hearing of the element')
  const versions = [original.version, copy.version]
  picture.land('load')
  assert.ok(original.version > versions[0]!, 'the texture made by hand written')
  assert.ok(copy.version > versions[1]!, 'and its clone')
  releaseSkyBackdrop(rt)
})

test('a picture that fails is said by name as it lands', () => {
  const { rt, said, follow } = backdropRuntime()
  const picture = landingImage()
  const map = new Texture(picture.image)
  follow({ map })
  assert.deepEqual(said, [], 'nothing said while it loads')
  const before = map.version
  picture.land('error')
  assert.ok(map.version > before, 'its failure is a write, which asks the image')
  follow({ map })
  assert.deepEqual(said, ['sky-backdrop-picture-refused'])
  releaseSkyBackdrop(rt)
})

test('a picture not loading asks nothing', () => {
  const told = () => assert.fail('nothing to wait for')
  hearPictureLoad(new Texture({ complete: true, naturalWidth: 4, addEventListener: told }))
  hearPictureLoad(new Texture({ width: 4, height: 2, addEventListener: told }))
  hearPictureLoad(new Texture(null))
})
