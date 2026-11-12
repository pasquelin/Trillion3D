// A running module is told its parts changed when their values did, and only then: a texture a
// part holds (the sky's backdrop picture) by itself — another texture is a change, the same one
// written again is not, and its own fields, its picture among them, are never read —, and so is a
// value that holds numbers in bulk.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Texture } from '../world/texture/texture.ts'
import { defineModule } from './descriptor.ts'
import { createModuleManager } from './manager.ts'

const PICTURED = defineModule({
  name: 'pictured',
  enabledByDefault: true,
  requires: [],
  parts: ['backdrop'],
})

test('a texture of a part is a change by itself, never by what it holds', () => {
  const updates: unknown[] = []
  const manager = createModuleManager([PICTURED], {
    pictured: { start: () => ({}), stop: () => {}, update: (_, parts) => updates.push(parts) },
  })
  // A picture whose fields lead back to it: read for its content, its key would never end.
  const map = new Texture({ data: new Float32Array(4), width: 1, height: 1 }, 'data', 'rgba32f')
  Object.assign(map.image as object, { owner: map })
  manager.set('page', 'pictured', { backdrop: { map } })
  manager.apply(undefined)
  manager.set('page', 'pictured', { backdrop: { map } })
  manager.apply(undefined)
  assert.equal(updates.length, 0, 'the same picture: no change')
  manager.set('page', 'pictured', { backdrop: { map, intensity: 2 } })
  manager.apply(undefined)
  assert.equal(updates.length, 1, 'a setting beside it: a change')
  const other = new Texture({ data: new Float32Array(4), width: 1, height: 1 }, 'data', 'rgba32f')
  manager.set('page', 'pictured', { backdrop: { map: other, intensity: 2 } })
  manager.apply(undefined)
  assert.equal(updates.length, 2, 'another picture: a change')
})

// A bulk value of a part — a sky light's cube given as data, any typed array, a buffer — is a change
// by itself too: a write of the module beside a 256-side cube reads none of its 1 179 648 numbers to
// key the parts, where each write sorted and wrote them all; another array is a change, the same one
// written again is none, as the module reads a cube by its array (`sky/skyLightCubemap.ts`).
test('a bulk value of a part is a change by itself, none of its elements read: a large cube costs no write beside it', () => {
  const updates: unknown[] = []
  const manager = createModuleManager([PICTURED], {
    pictured: { start: () => ({}), stop: () => {}, update: (_, parts) => updates.push(parts) },
  })
  const texels = new Float32Array(6 * 256 * 256 * 3)
  const write = (held: Float32Array, rotation?: number) => {
    const cube = { size: 256, texels: held }
    manager.set('page', 'pictured', { backdrop: { cube, raw: held.buffer, rotation } })
    manager.apply(undefined)
  }
  // Every reading of a bulk value's own keys, counted.
  const entries = Object.entries
  let enumerated = 0
  Object.entries = ((value: object) => {
    if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) enumerated++
    return entries(value)
  }) as typeof Object.entries
  try {
    write(texels)
    write(texels, 90)
    assert.equal(updates.length, 1, 'a setting beside it: a change')
    write(texels, 90)
    assert.equal(updates.length, 1, 'the same array written again: none')
    write(texels.slice(), 90)
    assert.equal(updates.length, 2, 'another array, the same numbers: a change')
  } finally {
    Object.entries = entries
  }
  assert.equal(enumerated, 0, 'no element read to key the parts')
})
