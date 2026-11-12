// A running module is told its parts changed when their values did, and only then: a texture a
// part holds (the sky's backdrop picture) by itself — another texture is a change, the same one
// written again is not, and its own fields, its picture among them, are never read —, and so is a
// field the module declares as data, whatever holds it.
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
  data: ['backdrop.cube.texels'],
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

/** `numbers` behind a view that counts each element read (`reads`). */
function counted<T extends object>(numbers: T) {
  const reads = { count: 0 }
  const view = new Proxy(numbers, {
    get(target, key, receiver) {
      if (typeof key === 'string' && /^\d+$/.test(key)) reads.count++
      return Reflect.get(target, key, receiver)
    },
  })
  return { view, reads }
}

// A field the module declares as data — a sky light's cube given as numbers — is a change by itself
// too, a typed array or a plain one (a saved world's): a write of the module beside a 256-side cube
// reads none of its 1 179 648 numbers to key the parts, where each write wrote them all; another
// array is a change, the same one written again is none, as the module reads a cube by its array
// (`sky/skyLightCubemap.ts`). Every other field is keyed by its value: an array of settings written
// again in another array, the same numbers, is no change.
test('a data field of a part is a change by itself, none of its elements read, whatever holds it; another field by its value', () => {
  const holders = [(n: Float32Array) => n.slice(), (n: Float32Array) => Array.from(n)]
  for (const made of holders) {
    const updates: unknown[] = []
    const manager = createModuleManager([PICTURED], {
      pictured: { start: () => ({}), stop: () => {}, update: (_, parts) => updates.push(parts) },
    })
    const numbers = counted(made(new Float32Array(6 * 256 * 256 * 3)))
    const write = (texels: object, rotation?: number) => {
      const cube = { size: 256, texels }
      manager.set('page', 'pictured', { backdrop: { cube, rotation, offset: [1, 2] } })
      manager.apply(undefined)
    }
    write(numbers.view)
    write(numbers.view, 90)
    assert.equal(updates.length, 1, 'a setting beside it: a change')
    write(numbers.view, 90)
    assert.equal(updates.length, 1, 'the same array written again, its other fields new: none')
    write(counted(made(new Float32Array(6 * 256 * 256 * 3))).view, 90)
    assert.equal(updates.length, 2, 'another array, the same numbers: a change')
    assert.equal(numbers.reads.count, 0, 'no element read to key the parts')
  }
})

// A write of one module merges and keys that module's parts alone: another one running, which no
// source wrote since, holds the parts it had — a drag of the sky's backdrop leaves the stats as they
// are, read through at no write of theirs.
// A running module's update that refuses its words (a merge of two sources' words refused) throws
// from the apply: the module is told again at the next one. Before, it was no longer written, and
// every later apply skipped it, its old parts kept, until written again.
test('a running module whose update threw is told again at the next apply, though nothing wrote it since', () => {
  let refused = true
  const told: unknown[] = []
  const manager = createModuleManager([PICTURED], {
    pictured: {
      start: () => ({}),
      stop: () => {},
      update: (_, parts) => {
        if (refused) throw new Error('MERGE_REFUSED')
        told.push(parts)
      },
    },
  })
  manager.set('page', 'pictured', { backdrop: { rotation: 0 } })
  manager.apply(undefined)
  manager.set('page', 'pictured', { backdrop: { rotation: 90 } })
  assert.throws(() => manager.apply(undefined), /MERGE_REFUSED/)
  refused = false
  manager.apply(undefined)
  assert.equal(told.length, 1, 'told at the next apply')
})

test('a write of one module leaves the parts of another running unread, and one written since is read again', () => {
  const OTHER = defineModule({ name: 'other', enabledByDefault: true, requires: [], parts: ['p'] })
  const updates: string[] = []
  const hooks = (name: string) => ({
    start: () => ({}),
    stop: () => {},
    update: () => void updates.push(name),
  })
  const manager = createModuleManager([PICTURED, OTHER], {
    pictured: hooks('pictured'),
    other: hooks('other'),
  })
  let reads = 0
  const fields = {
    get value() {
      reads++
      return 1
    },
  }
  manager.set('page', 'other', { p: fields })
  manager.apply(undefined)
  const started = reads
  manager.set('page', 'pictured', { backdrop: { rotation: 90 } })
  manager.apply(undefined)
  assert.deepEqual([reads, updates], [started, ['pictured']], 'the other running: not read')
  manager.set('page', 'other', { p: { value: 2 } })
  manager.apply(undefined)
  assert.deepEqual(updates, ['pictured', 'other'], 'written: read again, and told')
})
