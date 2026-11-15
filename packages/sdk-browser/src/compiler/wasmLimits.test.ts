// The memory a compilation in the page is given (`jobMemory`), and why a run that trapped stopped
// for want of it (`wantOfMemory`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { MAX_WASM_RAM_BUDGET_MB } from '../../../sdk-core/src/contracts/compilerAbi.ts'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  jobMemory,
  MEMORY_REFUSED_EVENT,
  megabytesOf,
  PAGE_BYTES,
  wantOfMemory,
} from './wasmLimits.ts'

/** The repository's root, from this folder. */
const REPOSITORY_ROOT = join(import.meta.dirname, '../../../..')
/** Where the compiler's allocator writes its refusal. */
const REFUSAL_SOURCE = 'packages/asset-compiler-rust/src/cli/refusal.rs'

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

/** The event the compiler's allocator writes (`cli/refusal.rs`), made of the very literals of its
 *  source and the numbers given: the contract both sides hold. */
function refusalEvent(asked: number, reached: number) {
  const rust = readFileSync(join(REPOSITORY_ROOT, REFUSAL_SOURCE), 'utf8')
  const literal = (number: string) =>
    new RegExp(`\\(\\s*"((?:[^"\\\\]|\\\\.)*)",\\s*${number},?\\s*\\)`)
      .exec(rust)?.[1]
      ?.replace(/\\"/g, '"')
  return JSON.parse(`${literal('asked')}${asked}${literal('reached')}${reached}}`) as {
    event: string
    asked: number
    reached: number
  }
}

test('a trap the compiler told for want of memory is its budget spent or the browser refusing', () => {
  const maximum = 16,
    end = maximum * PAGE_BYTES,
    asked = 4096
  const told = (bytes: number, reached: number) =>
    wantOfMemory(refusalEvent(bytes, reached), maximum)
  assert.equal(refusalEvent(1, 2).event, MEMORY_REFUSED_EVENT, 'the event the allocator writes')
  assert.deepEqual(told(asked, end - PAGE_BYTES + 1), { asked, by: 'budget' }, 'past its end')
  assert.deepEqual(told(asked, end - PAGE_BYTES), { asked, by: 'browser' }, 'a page within it')
  // A page asked a page from the end: with the allocator's own words, two pages, past it.
  assert.deepEqual(told(PAGE_BYTES, end - PAGE_BYTES), { asked: PAGE_BYTES, by: 'budget' })
  assert.equal(wantOfMemory(undefined, maximum), null, 'no refusal told')
  assert.equal(wantOfMemory({ asked }, maximum), null)
})
