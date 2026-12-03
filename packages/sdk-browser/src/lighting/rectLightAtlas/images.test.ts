// The pictures a host registers for the rectangle lights: a refresh is held by the picture's id and
// handed over as the picture is registered then, once; a picture replaced or forgotten before an
// image took the refresh — the rect light pictures module off, which takes none — leaves no image
// of it held.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRectLightImages } from './images.ts'

test('a refresh is handed over once, as the picture stands then; one replaced or forgotten holds none', () => {
  const images = createRectLightImages()
  const first = { width: 4, height: 4 }
  const second = { width: 8, height: 8 }
  images.set('window', first)
  images.refresh('window')
  images.refresh('window')
  assert.deepEqual(images.takeRefreshed(), [first], 'refreshed twice, handed once')
  assert.deepEqual(images.takeRefreshed(), [], 'handed over once')
  images.refresh('window')
  images.set('window', second)
  assert.deepEqual(images.takeRefreshed(), [], 'replaced: drawn anew, its refresh moot')
  images.refresh('window')
  images.set('window', null)
  assert.deepEqual(images.takeRefreshed(), [], 'forgotten: nothing held of it')
  images.refresh('door')
  assert.deepEqual(images.takeRefreshed(), [], 'a picture never registered refreshes nothing')
})

test('a refresh moves no version — the slots stay where they are — and says whether the picture is registered', () => {
  const images = createRectLightImages()
  images.set('window', { width: 4, height: 4 })
  const version = images.version
  assert.equal(images.refresh('window'), true)
  assert.equal(images.version, version, 'drawn again in place: no slot followed again')
  assert.equal(images.refresh('door'), false, 'none registered: nothing to draw again')
})
