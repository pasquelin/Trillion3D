// One world soaked through four phases (`soakPage.ts`) — a long play, the camera on a closed
// loop; edits of a merged cell, a box moved and back, another hidden and shown, a mesh of its own
// added and removed; the canvas resized from one box to another and back; the page hidden past its
// delay and shown again — ends each phase as it began it: the session ledger's bytes and
// allocations, the device's live buffers, textures and query sets, an empty retire list, what the
// program keeps (its heap's objects and the bytes behind its array buffers) grown by no cycle past
// its noise, nothing a closed session's teardown forgot for its close's sweep to destroy — the
// hidden phase closes one each cycle (`GpuDeviceLedger.forgotten`) —; and the play's last turn
// draws no slower than its first. Each phase is read after a
// warm-up of its own (the play's two turns of the loop, six cycles of edits, one resize, one hide),
// so what grows once to its steady size is in its start. The JIT is held still while it reads
// (`holdJitStill`): what grows then is what the program keeps.
//
//   node bench/dawn/proofs.ts tests/gpu/world/soak.gpu.ts
//
// Its mutants, each set by `TRILLION3D_SOAK_MUTANT` at every frame of the play, each red on its
// own reading: `buffer` (a buffer the ledger counts, never destroyed: buffers and bytes),
// `closure` (a closure kept: the heap), `bytes` (a typed array's bytes kept: the buffers),
// `encoder` (an encoder held open: the retire list), `slow`
// (2 µs more a frame: the last turn's frame time). With `TRILLION3D_SOAK_SNAPSHOTS=<folder>`, each
// phase writes a heap snapshot after its start's and its end's readings.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  assertSoundProof,
  runPageProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'
import type { Phase, Reading, Soak } from './soakPage.ts'
import type { CycleRead } from './soakReading.ts'
import { grownByCycle, heapBound, holdJitStill } from '../../kit/device/objectHeap.ts'

// The JIT held still before the page loads (`holdJitStill`): what the phases read is what the
// program keeps.
holdJitStill()

/** What the program keeps a phase may grow by the cycle (`grownByCycle`), compiled code left out
 *  (`heapBytes`: the JIT tiering a function up grows the heap with no object kept): four times the
 *  spread of what it keeps read back to back, collected, at its start (`heapBound`) — a move of
 *  that size is the collector's, not the code's —, and no less than 32 KB for a phase whose reads
 *  did not move at all: under two thirds of what the `closure` mutant is read to grow by the cycle,
 *  its rise over the play's floors but their largest step (1200 closures, some 60 bytes each with
 *  their context), a leak of 27 bytes a frame caught. */
const HEAP_FLOOR = 32 << 10
/** How much slower the play's last turn may draw than its first, at the 95th percentile. */
const SLOWER = 1.1
/** The run's bound: its phases take about fifteen minutes, the eleven hides two of them, the
 *  thirty-six cycles of edits eight, each of the sixty-six cycles read resting two seconds before
 *  it is read. */
const WITHIN_MS = 20 * 60_000

/** The heap `phase` may grow by (`heapBound`, `HEAP_FLOOR`). */
const phaseBound = (phase: Phase) => heapBound(phase.noise, HEAP_FLOOR)

/** The counts of `end` that differ from `start`'s, by key, as `end` less `start`. */
function moved(start: Record<string, number>, end: Record<string, number>) {
  const by: Record<string, number> = {}
  for (const key of new Set([...Object.keys(start), ...Object.keys(end)])) {
    const change = (end[key] ?? 0) - (start[key] ?? 0)
    if (change) by[key] = change
  }
  return by
}

/** The live resources of a reading, every kind together. */
const total = (reading: Reading) => Object.values(reading.kinds).reduce((sum, n) => sum + n, 0)

/** What a run prints: each phase's moves from its start to its end, the heap's noise and bound,
 *  its growth after each cycle — by the cycle, a leak; once, a growth to a steady size — beside
 *  the session's roots then (`CycleRead.roots`), the play's frame times, the resources held while
 *  the page was hidden, the widths reached. */
function told({ phases, p95, turns, hidden, widths, mutant }: Soak) {
  return {
    mutant,
    phases: phases.map((phase) => {
      const { name, base, noise, cycles, start, end } = phase
      return {
        ...{ name, noise, bound: phaseBound(phase), byCycle: grownByCycle(phase.cycles) },
        kept: end.kept - base.kept,
        buffers: end.buffers - base.buffers,
        heap: end.heap - base.heap,
        cycles: cycles.map(({ kept }) => kept - base.kept),
        cyclesBytes: cycles.map(({ bytes }) => bytes - start.bytes),
        cyclesLive: cycles.map(({ live }) => live - total(start)),
        cyclesHeap: cycles.map(({ heap }) => heap - base.heap),
        cyclesRoots: cycles.map(({ roots }) => roots),
        ...{ reached: end.reached, forgotten: end.forgotten },
        ...{ bytes: end.bytes - start.bytes, allocations: end.allocations - start.allocations },
        ...{ kinds: moved(start.kinds, end.kinds), labels: moved(start.labels, end.labels) },
        ...{ live: total(start), backlog: end.backlog },
      }
    }),
    ...{ p95, turns, hidden, widths },
  }
}

/** `phase` ends as it began, or holds less: none of its live resources more by kind, nor of its
 *  ledger's allocations — a compaction gives some back, a leak never does —, its ledger's bytes
 *  and its live resources grown by no cycle (`grownByCycle` over what each cycle read): the cut's
 *  lists are sized by the pages it packed when it was last made, which a reading finds either
 *  side of an edit, 1.8 KB apart — they come and go, a leak's floor rises —; its retire list
 *  empty, nothing it destroyed still reached, and what the program keeps grown by no cycle past
 *  its bound. */
function assertSteady(phase: Phase) {
  const { name, start, end, cycles } = phase
  const labels = JSON.stringify(moved(start.labels, end.labels))
  for (const [kind, count] of Object.entries(end.kinds))
    assert.ok(count <= (start.kinds[kind] ?? 0), `${name}: ${kind}s live more, by label ${labels}`)
  assert.ok(end.allocations <= start.allocations, `${name}: the session ledger's allocations grew`)
  for (const [what, of] of [
    ['ledger bytes', (read: CycleRead) => read.bytes],
    ['live resources', (read: CycleRead) => read.live],
  ] as const)
    assert.ok(grownByCycle(cycles, of) <= 0, `${name}: its ${what} grew by the cycle`)
  assert.equal(end.backlog.retired, 0, `${name}: resources retired, never destroyed`)
  assert.equal(end.backlog.open, 0, `${name}: encoders left open`)
  assert.equal(
    end.backlog.orphaned,
    start.backlog.orphaned,
    `${name}: a session's encoder orphaned`,
  )
  assert.deepEqual(end.reached, {}, `${name}: destroyed, still reached once the collector ran`)
  // A session closed — each of the hidden phase's cycles closes one —: its teardown forgot nothing
  // its close's sweep then destroyed, which the live counts above never see.
  assert.deepEqual(end.forgotten, {}, `${name}: forgotten by a closed session's teardown`)
  const grown = grownByCycle(phase.cycles)
  const bound = phaseBound(phase)
  assert.ok(
    grown <= bound,
    `${name}: what the program keeps grew ${grown} bytes by the cycle, past ${bound}`,
  )
}

test(
  'a world played long, resized and hidden in turn ends every phase as it began it',
  { timeout: WITHIN_MS },
  async () => {
    const result = (await runPageProof(
      resolve(import.meta.dirname, 'soakPage.ts'),
      'soak',
    )) as PageProofResult & Soak
    assertSoundProof(result)
    console.log(JSON.stringify(told(result)))
    const { phases, p95, hidden, widths, sizes } = result
    assert.deepEqual(
      phases.map((phase) => phase.name),
      ['play', 'edits', 'resize', 'hidden'],
    )
    assert.ok(
      widths.includes(sizes[1][0]) && widths.at(-1) === sizes[0][0],
      `the canvas took both boxes: ${widths}`,
    )
    const opened = total(phases[3].start)
    assert.ok(
      hidden.length > 0 && hidden.every((held) => held < opened),
      `a page hidden past its delay gives its session back: ${hidden} live, ${opened} drawing`,
    )
    for (const phase of phases) assertSteady(phase)
    assert.ok(
      p95.last <= p95.first * SLOWER,
      `the play's last turn drew in ${p95.last} ms (p95), its first in ${p95.first} ms`,
    )
  },
)
