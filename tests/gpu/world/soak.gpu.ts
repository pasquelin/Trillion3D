// One world soaked through three phases (`soakPage.ts`) — a long play, the camera on a closed
// loop; the canvas resized from one box to another and back; the page hidden past its delay and
// shown again — ends each phase as it began it: the session ledger's bytes and allocations, the
// device's live buffers, textures and query sets, an empty retire list, a heap that grows by no
// cycle past its noise; and the play's last turn draws no slower than its first. Each phase is read after a warm-up of
// its own (the play's two turns of the loop, one resize, one hide), so what grows once to its
// steady size is in its start. The JIT is held still while it reads (`STILL_JIT`): what grows then
// is what the program keeps.
//
//   node bench/dawn/proofs.ts tests/gpu/world/soak.gpu.ts
//
// Its mutants, each set by `TRILLION3D_SOAK_MUTANT` at every frame of the play, each red on its
// own reading: `buffer` (a buffer the ledger counts, never destroyed: buffers and bytes),
// `closure` (a closure kept: the heap), `encoder` (an encoder held open: the retire list), `slow`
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
import { heapBound } from '../../kit/device/objectHeap.ts'
import { setFlagsFromString } from 'node:v8'

/** The JIT held still, set before the page loads: a function's feedback made at its first call —
 *  not once it ran long enough, which a function run once a cycle reaches a cycle or ten later,
 *  each growing the heap by its feedback —, no tier compiling code mid-phase — the baseline one
 *  neither, which compiles a function run a few times a session once enough sessions ran it, 17,000
 *  code records more over ten hides, some in the heap the phase reads —, no bytecode flushed
 *  and compiled again. The heap the phases read is then what the program keeps; the code runs in
 *  the interpreter, the play's turns alike. */
const STILL_JIT = [
  '--no-lazy-feedback-allocation',
  '--no-sparkplug',
  '--no-turbofan',
  '--no-maglev',
  '--no-flush-bytecode',
]
for (const flag of STILL_JIT) setFlagsFromString(flag)

/** The heap's objects a phase may grow by the cycle (`grownByCycle`), compiled code left out
 *  (`heapBytes`: the JIT tiering a function up grows the heap with no object kept): four times the
 *  spread of the objects read back to back, collected, at its start (`heapBound`) — a move of that
 *  size is the collector's, not the code's —, and no less than 32 KB for a phase whose reads did
 *  not move at all: under half of what the `closure` mutant keeps over the play's last two cycles
 *  (1200 closures, some 60 bytes each with their context), a leak of 27 bytes a frame caught. */
const HEAP_FLOOR = 32 << 10
/** How much slower the play's last turn may draw than its first, at the 95th percentile. */
const SLOWER = 1.1
/** The run's bound: its phases take about five minutes, the eleven hides two of them. */
const WITHIN_MS = 10 * 60_000

/** The heap `phase` may grow by (`heapBound`, `HEAP_FLOOR`). */
const phaseBound = (phase: Phase) => heapBound(phase.noise, HEAP_FLOOR)

/** How much `phase`'s heap grew by the cycle: the least its objects read after its last third of
 *  cycles over the least after its first third. A leak grows them cycle after cycle; what grows
 *  once to a steady size, or comes and goes within a few cycles — a table's room following the
 *  most resources a resize holds at once, a ring's turn —, is left out by the least. */
function grownByCycle({ cycles }: Phase) {
  const third = Math.max(1, Math.floor(cycles.length / 3))
  let first = Infinity,
    last = Infinity
  for (let at = 0; at < third; at++) first = Math.min(first, cycles[at].objects)
  for (let at = cycles.length - third; at < cycles.length; at++)
    last = Math.min(last, cycles[at].objects)
  return last - first
}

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
 *  its growth after each cycle — by the cycle, a leak; once, a growth to a steady size —, the
 *  play's frame times, the resources held while the page was hidden, the widths reached. */
function told({ phases, p95, hidden, widths, mutant }: Soak) {
  return {
    mutant,
    phases: phases.map((phase) => {
      const { name, base, noise, cycles, start, end } = phase
      return {
        ...{ name, noise, bound: phaseBound(phase), byCycle: grownByCycle(phase) },
        objects: end.objects - base.objects,
        heap: end.heap - base.heap,
        cycles: cycles.map(({ objects }) => objects - base.objects),
        cyclesHeap: cycles.map(({ heap }) => heap - base.heap),
        reached: end.reached,
        ...{ bytes: end.bytes - start.bytes, allocations: end.allocations - start.allocations },
        ...{ kinds: moved(start.kinds, end.kinds), labels: moved(start.labels, end.labels) },
        ...{ live: total(start), backlog: end.backlog },
      }
    }),
    ...{ p95, hidden, widths },
  }
}

/** `phase` ends as it began: its live resources, its ledger, its retire list, nothing it destroyed
 *  still reached, and its heap's objects grown by no cycle past its bound. */
function assertSteady(phase: Phase) {
  const { name, start, end } = phase
  const labels = JSON.stringify(moved(start.labels, end.labels))
  assert.deepEqual(end.kinds, start.kinds, `${name}: live resources by kind, by label ${labels}`)
  assert.equal(end.bytes, start.bytes, `${name}: the session ledger's bytes`)
  assert.equal(end.allocations, start.allocations, `${name}: the session ledger's allocations`)
  assert.equal(end.backlog.retired, 0, `${name}: resources retired, never destroyed`)
  assert.equal(end.backlog.open, 0, `${name}: encoders left open`)
  assert.equal(
    end.backlog.orphaned,
    start.backlog.orphaned,
    `${name}: a session's encoder orphaned`,
  )
  assert.deepEqual(end.reached, {}, `${name}: destroyed, still reached once the collector ran`)
  const grown = grownByCycle(phase)
  const bound = phaseBound(phase)
  assert.ok(
    grown <= bound,
    `${name}: the heap's objects grew ${grown} bytes by the cycle, past ${bound}`,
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
      ['play', 'resize', 'hidden'],
    )
    assert.ok(
      widths.includes(sizes[1][0]) && widths.at(-1) === sizes[0][0],
      `the canvas took both boxes: ${widths}`,
    )
    const opened = total(phases[2].start)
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
