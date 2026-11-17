// The memory a compilation in the page is given (`jobMemory`), and why a run that trapped stopped
// for want of it (`wantOfMemory`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { MAX_WASM_RAM_BUDGET_MB } from '../../../sdk-core/src/contracts/compilerAbi.ts'
import { readFileSync } from 'node:fs'
import { jobMemory, MEMORY_REFUSED_EVENT, megabytesOf, wantOfMemory } from './wasmLimits.ts'
import { PAGE_BYTES } from '../wasm/wasmMemory.ts'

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

/** The source of the compiler's allocator that writes its refusal, read once. */
const RUST = readFileSync(
  new URL('../../../asset-compiler-rust/src/cli/refusal.rs', import.meta.url),
  'utf8',
)
/** The literal `RUST` writes before `number`. */
const literal = (number: string) =>
  new RegExp(`\\(\\s*"((?:[^"\\\\]|\\\\.)*)",\\s*${number},?\\s*\\)`)
    .exec(RUST)?.[1]
    ?.replace(/\\"/g, '"')
/** What the allocator writes before the bytes asked, before their alignment, and before the
 *  bytes reached. */
const BEFORE_ASKED = literal('asked'),
  BEFORE_ALIGN = literal('align'),
  BEFORE_REACHED = literal('reached')

/** The event the compiler's allocator writes (`cli/refusal.rs`), made of the very literals of its
 *  source and the numbers given: the contract both sides hold. */
function refusalEvent(asked: number, align: number, reached: number) {
  const line = `${BEFORE_ASKED}${asked}${BEFORE_ALIGN}${align}${BEFORE_REACHED}${reached}}`
  return JSON.parse(line) as { event: string; asked: number; align: number; reached: number }
}

test('a trap the compiler told for want of memory is its budget spent or the browser refusing', () => {
  const maximum = 16,
    end = maximum * PAGE_BYTES,
    asked = 4096
  const told = (bytes: number, reached: number, align = 8) =>
    wantOfMemory(refusalEvent(bytes, align, reached), maximum)
  assert.deepEqual(
    refusalEvent(1, 2, 3),
    { event: MEMORY_REFUSED_EVENT, job: '', asked: 1, align: 2, reached: 3 },
    'the event the allocator writes',
  )
  assert.deepEqual(told(asked, end - PAGE_BYTES + 1), { asked, by: 'budget' }, 'past its end')
  assert.deepEqual(told(asked, end - PAGE_BYTES), { asked, by: 'browser' }, 'a page within it')
  // A page asked a page from the end: with the allocator's own words, two pages, past it.
  assert.deepEqual(told(PAGE_BYTES, end - PAGE_BYTES), { asked: PAGE_BYTES, by: 'budget' })
  assert.equal(wantOfMemory(undefined, maximum), null, 'no refusal told')
  assert.equal(wantOfMemory({ asked }, maximum), null)
})

// A compiler module built before its refusal said an alignment — a page's own `compilerModule`, or
// one not built again — keeps the split it had: its line is read at the allocator's own alignment.
test('a refusal that says no alignment is counted at the allocator’s own', () => {
  const maximum = 16,
    reached = (maximum - 1) * PAGE_BYTES
  const by = (asked: number) => wantOfMemory({ asked, reached }, maximum)?.by
  assert.equal(by(PAGE_BYTES - 91), 'browser', 'the most a page holds')
  assert.equal(by(PAGE_BYTES - 90), 'budget', 'a byte more')
})

// The allocator's own words, by its source: 91 bytes at most past an allocation of an alignment up
// to 16 — its request rounded to a chunk, 19, and the room a growth asks past it, 72 —, and past
// 16 the alignment and 16 more, its aligned path's: the last page of the end holds exactly the most.
test("a growth counts the allocator's words at the allocation's alignment", () => {
  const maximum = 16,
    lastPage = (maximum - 1) * PAGE_BYTES
  const by = (asked: number, align: number) =>
    wantOfMemory(refusalEvent(asked, align, lastPage), maximum)?.by
  assert.equal(by(PAGE_BYTES - 91, 8), 'browser', 'the most a page holds, at 8')
  assert.equal(by(PAGE_BYTES - 90, 8), 'budget', 'a byte more')
  assert.equal(by(PAGE_BYTES - 91, 16), 'browser', 'at 16, the same path')
  assert.equal(by(PAGE_BYTES - 90, 16), 'budget')
  assert.equal(by(PAGE_BYTES - 91 - 144, 128), 'browser', 'at 128, its aligned path')
  assert.equal(by(PAGE_BYTES - 90 - 144, 128), 'budget', 'a byte more')
  assert.equal(by(PAGE_BYTES - 90 - 144, 16), 'browser', 'the same bytes at 16 fit')
})
