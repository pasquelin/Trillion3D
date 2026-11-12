// A leaf's clusters tested in the cold table's bit sets word by word, masked at both ends
// (`recordWgsl.ts`, `bitRange`): the shipped WGSL, run in JavaScript, against every bit read alone.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { mulberry32 } from '../../../../../math/src/sequence/random.ts'
import { DAG_RECORD_WGSL } from './recordWgsl.ts'

test('a range of cluster records reads as each of its bits would, within a word and across words', () => {
  // Two sets of four words, the second opening at word 4: bits a seeded walk sets, a word whole
  // and an empty one among them.
  const random = mulberry32(7)
  const words = Uint32Array.from({ length: 8 }, () => (random() * 2 ** 32) >>> 0)
  words[1] = 0xffffffff
  words[2] = 0
  const bit = (set: number, n: number) => (words[set + (n >>> 5)] >>> (n & 31)) & 1
  const run = shaderRun<{
    bitRange(set: number, first: number, count: number, all: boolean): boolean
  }>(DAG_RECORD_WGSL, ['bitRange'], {
    coldAt: (i: number) => words[i],
    cutView: { clusterCount: 128 },
  })
  let ranges = 0
  for (const set of [0, 4])
    for (let first = 0; first < 128; first += 3)
      for (const count of [0, 1, 2, 5, 31, 32, 33, 64])
        if (first + count <= 128)
          for (const all of [true, false]) {
            const bits = Array.from({ length: count }, (_, k) => bit(set, first + k))
            const want = all ? bits.every(Boolean) : bits.some(Boolean)
            assert.equal(
              run.bitRange(set, first, count, all),
              want,
              `${set} ${first}+${count} ${all}`,
            )
            ranges++
          }
  assert.ok(ranges > 1000, `${ranges} ranges`)
})
