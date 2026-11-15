// A texture kept for a size (`sizedTexture.ts`): kept while the size holds, made again — the old one
// retired — when it moves, the size it was made at copied, so that a caller may hand the size it
// writes in place each image and allocate nothing while it holds.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { destroyRetired } from './frameRetire.ts'
import { sizedFor, sizedTexture } from './sizedTexture.ts'

const SPEC = { label: 'Trillion3D sized texture', format: 'r32float', usage: 0x10 } as const

test('a live size written in place makes the texture again: the size it was made at is its own', () => {
  const { device, textures, destroyed } = fakeDevice()
  const live: [number, number] = [8, 4]
  const held = sizedTexture(device, undefined, live, SPEC)!
  assert.equal(sizedTexture(device, held, live, SPEC), held, 'the same size: kept')
  live[0] = 16
  const grown = sizedTexture(device, held, live, SPEC)!
  assert.notEqual(grown, held, 'the size moved under it: made again')
  assert.deepEqual([...grown.size], [16, 4])
  assert.equal(textures.length, 2)
  destroyRetired(device)
  assert.ok(destroyed.includes(held.texture), 'the old one retired, then destroyed')
})

// Behaviour: a texture is kept for the size it was made at, its width and height each, never one
// alone. Mutant: a test of the width alone keeps a texture of another height.
test('a texture is kept for its width and its height, both', () => {
  const { device } = fakeDevice()
  const held = sizedTexture(device, undefined, [8, 4], SPEC)!
  assert.deepEqual(
    [sizedFor(held, 8, 4), sizedFor(held, 8, 5), sizedFor(held, 9, 4)],
    [true, false, false],
  )
})
