// A call into the physics module may grow its memory — a carry buffer sized for a soft body of
// thousands of vertices, a scene query's hits —, which detaches the buffer read before it (or, shared,
// leaves it too short): every view of the module's memory is made from the address the call answers,
// after it (`viewAt`, `joltModule.ts`), never from a buffer read first. A fake module grows its
// memory in the very call that answers the address.
import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_PHYSICS_BUDGET } from '../../../sdk-core/src/physics/options.ts'
import { CAST_WORDS, HIT_WORDS } from '../../../sdk-core/src/physics/layout.ts'
import { startJolt } from './joltModule.ts'

const PAGE = 65536
/** Where the fake module keeps its carried ids, its carry words and a query's hits. */
const [IDS, CARRY, QUERY, HITS] = [1024, 2048, 4096, 8192]

/** A module of one page whose `jolt_carry_buffer` and `jolt_cast` grow its memory by a page
 *  before they answer, its hits written into the memory grown. */
function growing() {
  const memory = new WebAssembly.Memory({ initial: 1, maximum: 8 })
  const grow = () => void memory.grow(1)
  const exports = {
    _initialize() {},
    jolt_init: () => 0,
    jolt_penetration_slop: () => 0,
    jolt_buffer: (which: number) => 128 + which * 64,
    jolt_carry_ids: () => IDS,
    jolt_carry_buffer: () => (grow(), CARRY),
    jolt_carry_load() {},
    jolt_cast_buffer: () => QUERY,
    jolt_cast(count: number) {
      grow()
      new Uint32Array(memory.buffer, HITS, count * HIT_WORDS).fill(7)
      return HITS
    },
  }
  const budget = { ...DEFAULT_PHYSICS_BUDGET, bodies: 4, contactEvents: 4 }
  const jolt = startJolt({ exports: exports as never, memory }, budget, 1, 1 / 60, 10)
  return { jolt, memory }
}

test('carried words are written where the module answers, after it grew its memory', () => {
  const { jolt, memory } = growing()
  const words = Uint32Array.of(3, 1, 4, 1, 5)
  assert.doesNotThrow(() => jolt.carryIn(words, Uint32Array.of(9), Uint32Array.of()))
  assert.equal(memory.buffer.byteLength, 2 * PAGE, 'it grew')
  assert.deepEqual(new Uint32Array(memory.buffer, CARRY, words.length), words)
  assert.deepEqual(new Uint32Array(memory.buffer, IDS, 1), Uint32Array.of(9))
})

test('a scene query’s hits are read where the module answers, after it grew its memory', () => {
  const { jolt } = growing()
  const hits = jolt.cast(new Uint32Array(2 * CAST_WORDS))
  assert.deepEqual(hits, new Uint32Array(2 * HIT_WORDS).fill(7))
})
