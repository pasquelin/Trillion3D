// A fog cube is its texels array, as the sky light's is (`checkedCube`): a write of the sky that
// holds the same array reads none of its numbers again. Before, each write of the backdrop under a
// drag walked every texel of the fog cube twice — the sky word's check and the sky's update —,
// 1 179 648 numbers for a cube of 256 texels a face.
import test from 'node:test'
import assert from 'node:assert/strict'
import { validateFogCubemap } from './fogCubemap.ts'

/** `numbers` behind a view that counts each element read (`reads`). */
function counted(numbers: number[]) {
  const reads = { count: 0 }
  const view = new Proxy(numbers, {
    get(target, key, receiver) {
      if (typeof key === 'string' && /^\d+$/.test(key)) reads.count++
      return Reflect.get(target, key, receiver)
    },
  })
  return { view, reads }
}

test('a fog cube is read through once while its texels array is the same; another array is read, and refused where a number is below zero', () => {
  const { view, reads } = counted(new Array<number>(6 * 2 * 2 * 3).fill(0.5))
  const fog = { cubemap: { size: 2, texels: view } }
  validateFogCubemap(fog.cubemap, fog)
  assert.equal(reads.count, 72, 'every number checked once')
  validateFogCubemap({ ...fog.cubemap, tint: [1, 1, 1] }, fog)
  assert.equal(reads.count, 72, 'the same array written again: none read again')
  const below = new Array<number>(72).fill(0.5)
  below[5] = -1
  assert.throws(
    () => validateFogCubemap({ size: 2, texels: below }, fog),
    /cubemap\.texels expects finite numbers ≥ 0/,
  )
})
