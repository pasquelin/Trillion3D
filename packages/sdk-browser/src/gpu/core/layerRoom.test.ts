import assert from 'node:assert/strict'
import test from 'node:test'
import { IDLE_KEEP_IMAGES } from './idleKeep.ts'
import { destroyRetired, retire } from './frameRetire.ts'
import { perViewLayers, type LayerRoom } from './layerRoom.ts'

const device = {} as GPUDevice
const key = {}

test('a window of images asking nothing ends too, and lets a bigger set go', () => {
  const destroyed: number[] = []
  let made = 0
  const views = perViewLayers<LayerRoom & { id: number }>({
    make: () => ({ id: ++made }),
    retire: (old, replaced) =>
      retire(old.device, { destroy: () => destroyed.push(old.id) }, replaced),
  })
  const first = views.layers(key, device, 1, 1, 4, 0)
  // Images without an ask: folded by keep, none by layers; the first window still holds the first ask, the second asks nothing.
  for (let frame = 1; frame <= 2 * IDLE_KEEP_IMAGES; frame++) views.keep(key, frame)
  // The window ended below what is held: the set was released (retired with the frame, destroyed on its drain).
  const next = views.layers(key, device, 1, 1, 1, 2 * IDLE_KEEP_IMAGES + 1)
  assert.notEqual(next, first)
  assert.equal(next.capacity, 1)
  destroyRetired(device)
  assert.deepEqual(destroyed, [first.id])
})

test('the extra part asked in a window stays through the start of the next, and goes when a window ends without it', () => {
  const alsos: boolean[] = []
  const views = perViewLayers<LayerRoom & { also: boolean }>({
    make: (_room, also) => {
      alsos.push(also)
      return { also }
    },
    lacks: (have, also) => have.also !== also,
    retire: () => {},
  })
  const ask = (frame: number, also: boolean) => views.layers(key, device, 1, 1, 2, frame, also)
  const first = ask(0, true)
  // The first window asked it and ends on an image that does not: the set keeps it.
  assert.equal(ask(IDLE_KEEP_IMAGES, false), first)
  // The next window has not asked it yet: nothing is remade while the window before asked it.
  assert.equal(ask(IDLE_KEEP_IMAGES + 1, false), first)
  assert.equal(ask(IDLE_KEEP_IMAGES + 2, false), first)
  assert.deepEqual(alsos, [true])
  // That window ends without it: the set is made again without the extra part.
  const without = ask(2 * IDLE_KEEP_IMAGES, false)
  assert.notEqual(without, first)
  assert.deepEqual(alsos, [true, false])
})

test('keep leaves an image that layers already folded alone', () => {
  const views = perViewLayers<LayerRoom>({ make: () => ({}), retire: () => {} })
  const first = views.layers(key, device, 1, 1, 2, 0)
  views.layers(key, device, 1, 1, 2, 5)
  views.keep(key, 5)
  assert.equal(first.foldedAt, 5)
  assert.equal(views.layers(key, device, 1, 1, 2, 6), first)
})

test('a set of another size is made again', () => {
  let made = 0
  const views = perViewLayers<LayerRoom>({ make: () => (made++, {}), retire: () => {} })
  const first = views.layers(key, device, 4, 4, 2, 0)
  assert.equal(views.layers(key, device, 4, 4, 2, 1), first)
  assert.notEqual(views.layers(key, device, 4, 5, 2, 2), first)
  assert.equal(made, 2)
})
