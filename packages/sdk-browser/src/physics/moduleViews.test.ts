// The records of each kind a step leaves and the character's state stand where they stood step
// after step: read after every step, they make no view of the module's memory (`keptView`,
// `joltModule.ts`) — the view made last is read again —, and once the memory grew, or the count of
// words changed, they are read on a view of the memory as it stands. A fake module answers fixed
// places, its ragdolls' count of words set by the test.
import test from 'node:test'
import assert from 'node:assert/strict'
import v8 from 'node:v8'
import { DEFAULT_PHYSICS_BUDGET } from '../../../sdk-core/src/physics/options.ts'
import { gcOf } from '../../../sdk-core/src/runtime/collect.fixture.ts'
import { startJolt } from './joltModule.ts'

const gc = gcOf()

/** Where the fake module keeps the ragdolls' words, the vehicles', the soft bodies' and the
 *  character's state, and the words each of the first three holds. */
const [RAGDOLLS, VEHICLES, SOFT, CHARACTER] = [1024, 2048, 3072, 4096]
const WORDS = 40

/** A module of one page whose records stand at fixed places; `words.ragdolls` the count of the
 *  ragdolls' words it answers. */
function fixed() {
  const memory = new WebAssembly.Memory({ initial: 1, maximum: 4 })
  const words = { ragdolls: WORDS }
  const exports = {
    _initialize() {},
    jolt_init: () => 0,
    jolt_penetration_slop: () => 0,
    jolt_buffer: (which: number) => 128 + which * 64,
    jolt_ragdolls: () => RAGDOLLS,
    jolt_ragdoll_words: () => words.ragdolls,
    jolt_vehicles: () => VEHICLES,
    jolt_vehicle_words: () => WORDS,
    jolt_soft: () => SOFT,
    jolt_soft_words: () => WORDS,
    jolt_character: () => CHARACTER,
  }
  const budget = { ...DEFAULT_PHYSICS_BUDGET, bodies: 4, contactEvents: 4 }
  const jolt = startJolt({ exports: exports as never, memory }, budget, 1, 1 / 60, 10)
  return { jolt, memory, words }
}

/** The bytes `read` makes a call, warmed first: the least of twenty windows of 200 calls, each
 *  after a collection — a call that makes nothing fills no young space, and no collection cuts a
 *  window of one that makes a view. */
function bytesPerRead(read: () => unknown) {
  for (let i = 0; i < 20_000; i++) read()
  let least = Infinity
  for (let w = 0; w < 20; w++) {
    gc()
    const before = v8.getHeapStatistics().used_heap_size
    for (let i = 0; i < 200; i++) read()
    least = Math.min(least, (v8.getHeapStatistics().used_heap_size - before) / 200)
  }
  return least
}

test('the records a step leaves, read after every step, make no view of the module memory', () => {
  const { jolt } = fixed()
  const reads = {
    ragdolls: () => jolt.ragdolls(),
    vehicles: () => jolt.vehicles(),
    soft: () => jolt.soft(),
    character: () => jolt.character(),
  }
  // A view of the module's memory is some 50 to 100 bytes of heap: one a read if each made one.
  for (const [name, read] of Object.entries(reads)) {
    const bytes = bytesPerRead(read)
    assert.ok(bytes < 16, `${name}: ${bytes} bytes a read`)
  }
})

test('the memory grown or the count of words changed, the records are read as they stand', () => {
  const { jolt, memory, words } = fixed()
  const before = jolt.ragdolls()
  assert.equal(jolt.ragdolls(), before, 'the same place and count: the view made last')
  memory.grow(1)
  new Uint32Array(memory.buffer, RAGDOLLS, WORDS).fill(7)
  const grown = jolt.ragdolls()
  assert.equal(before.length, 0, 'the view read before the growth is detached')
  assert.equal(grown.buffer, memory.buffer)
  assert.deepEqual(Array.from(grown), new Array(WORDS).fill(7))
  words.ragdolls = 12
  assert.deepEqual(Array.from(jolt.ragdolls()), new Array(12).fill(7))
  words.ragdolls = 0
  assert.equal(jolt.ragdolls().length, 0, 'no words: none read')
})
