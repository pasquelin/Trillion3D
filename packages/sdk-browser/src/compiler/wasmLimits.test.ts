// The memory a compilation in the page is given (`jobMemory`), and why a run that trapped stopped
// for want of it (`wantOfMemory`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { MAX_WASM_RAM_BUDGET_MB } from '../../../sdk-core/src/contracts/compilerAbi.ts'
import { jobMemory, megabytesOf, wantOfMemory } from './wasmLimits.ts'

/** A module as the compiler's is built: a few pages of data and main stack, 4 GiB to grow in. */
const MODULE = { initial: 17, maximum: 65536 }

test("a job's memory ends at its budget and the room no budget counts, within the module's", () => {
  const room = megabytesOf(MODULE.maximum) - MAX_WASM_RAM_BUDGET_MB
  for (const budget of [64, 3072, MAX_WASM_RAM_BUDGET_MB]) {
    const { initial, maximum } = jobMemory(MODULE, budget)
    assert.equal(initial, MODULE.initial, `${budget} MB: the module's start`)
    assert.equal(megabytesOf(maximum), budget + room, `${budget} MB: its budget and the room`)
  }
  assert.equal(jobMemory(MODULE, 8192).maximum, MODULE.maximum, "never past the module's end")
  const large = { initial: 40_000, maximum: 65536 }
  assert.equal(jobMemory(large, 64).maximum, large.initial, 'never below its start')
})

test('a trap for want of memory is its budget spent or the browser refusing; another is none', () => {
  const maximum = 16
  const said = 'memory allocation of 4096 bytes failed'
  const past = wantOfMemory(said, 2 ** 20 - 1024, maximum)
  assert.deepEqual(past, { asked: 4096, by: 'budget' }, 'the allocation past its end')
  const within = wantOfMemory(said, 2 ** 19, maximum)
  assert.deepEqual(within, { asked: 4096, by: 'browser' }, 'the allocation within its end')
  assert.equal(wantOfMemory('RuntimeError: unreachable', 2 ** 20, maximum), null)
  assert.equal(wantOfMemory(undefined, 2 ** 20, maximum), null)
})
