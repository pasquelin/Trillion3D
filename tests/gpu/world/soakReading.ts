// The readings of the soak proof's page (`soakPage.ts`): what a phase's start or end reads of the
// world and its device — the session's ledger, the device's live resources by kind from outside the
// engine (`liveResources.ts`), the destroyed ones still reached, what the program keeps, the retire
// list's backlog —, once it rested past the engine's idle holds, drained the device's queue and
// collected the heap; a phase: read, its cycles run, each read rested as well, read again; and the
// play's turns, each frame's draw on the CPU told from the wait for its work on the GPU.
import { quantileOf } from '../../../packages/math/src/scalar/quantile.ts'
import type { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { retireBacklog } from '../../../packages/sdk-browser/src/gpu/core/frameRetire.ts'
import { gpuDeviceLedgerOf } from '../../../packages/sdk-browser/src/gpu/core/deviceLedger.ts'
import { collectUntil } from '../../../packages/sdk-core/src/runtime/collect.fixture.ts'
import { collectedHeapBytes, heapNoise, writeSnapshot } from '../../kit/device/objectHeap.ts'
import type { countLive } from '../../kit/device/liveResources.ts'
import type { keepWorldRuntime } from '../../kit/device/pagesRuntime.ts'

/** Past the idle holds of what the page's frames keep (`holdIdle`, a second): what a burst of
 *  frames kept for itself is let go before a reading, at its start as at its end. The page workers'
 *  hold (ten seconds) is not one of them: the workers its cuts ask stay from a reading to the next,
 *  as many at each, and hand each request's bytes back with its answer (`handedOver`). */
const REST_MS = 2000
/** The folder each phase writes a heap snapshot into after its start's and its end's readings,
 *  `soak-<phase>-<start|end>.heapsnapshot`; none by default. */
const SNAPSHOTS = process.env.TRILLION3D_SOAK_SNAPSHOTS ?? null

export type World = ReturnType<typeof createWorld>
export type Soaked = {
  world: World
  canvas: HTMLCanvasElement
  device: GPUDevice
  counter: ReturnType<typeof countLive>
  runtime: ReturnType<typeof keepWorldRuntime>
}

/** What a phase's start or end reads: the session ledger's bytes and allocations, what the
 *  teardowns of the sessions closed on the device so far forgot, bytes by label — the hidden
 *  phase's cycles each close one (`GpuDeviceLedger.forgotten`) —, the device's live resources by
 *  kind and by label, the destroyed ones something still reaches once the collector ran
 *  (`countLive().reached`), the heap in use after a collection — its objects, compiled code left
 *  out, and in all (`heapBytes`) —, the retire list. */
export type Reading = {
  bytes: number
  allocations: number
  forgotten: Record<string, number>
  kinds: Record<string, number>
  labels: Record<string, number>
  reached: Record<string, number>
  objects: number
  heap: number
  buffers: number
  kept: number
  backlog: ReturnType<typeof retireBacklog>
}
/** A phase read at its start and its end, with the heap its growth is read from (`base`: read
 *  with its start's reading held, as its end's heap is, so the counts that reading holds are no
 *  growth), the objects' noise there and the heap, collected, after each of its cycles. */
type Cycle = Awaited<ReturnType<typeof collectedHeapBytes>>
/** What a cycle's end reads: the heap, collected, then the session ledger's bytes and the device's
 *  live resources — a growth of either by the cycle is a leak as the heap's is —, and the session's
 *  roots: how many its cut walks, how many of them were let go for good, and the compactions that
 *  gave such roots back so far (`ranksEpoch`), which what the program keeps falls at. */
export type CycleRead = Cycle & { bytes: number; live: number; roots: [number, number, number] }
export type Phase = {
  name: string
  base: Cycle
  noise: number
  cycles: CycleRead[]
  start: Reading
  end: Reading
}
/** `soaked` rested past the engine's idle holds, its device's queue drained, the destroyed
 *  resources the collector let go dropped from the count's watch (`reachable`), so the proof's own
 *  instrument keeps none of them when the heap is read. */
async function rest({ counter }: Soaked) {
  await new Promise((done) => setTimeout(done, REST_MS))
  await counter.settled()
  await collectUntil(() => counter.reachable() === 0)
}

/** What the world holds now, read once it rested (`rest`): the heap is read before the counts,
 *  which the reading then holds. */
async function reading(soaked: Soaked): Promise<Reading> {
  const { device, counter, runtime } = soaked
  await rest(soaked)
  const heap = await collectedHeapBytes()
  const ledger = gpuDeviceLedgerOf(runtime()?.gpu.device)?.snapshot()
  return {
    bytes: ledger?.bytes ?? 0,
    allocations: ledger?.live ?? 0,
    forgotten: Object.fromEntries(gpuDeviceLedgerOf(device)?.forgotten ?? []),
    kinds: counter.kinds(),
    labels: counter.labels(),
    reached: counter.reached(),
    ...heap,
    backlog: retireBacklog(device),
  }
}

/** What `soaked` holds at a cycle's end (`CycleRead`), rested as a phase's start and end are
 *  (`rest`) — what a burst of frames holds for a second is no cycle's —: the heap read first,
 *  collected, the counts after it, so the heap holds none of them. */
async function cycleReading(soaked: Soaked): Promise<CycleRead> {
  const { counter, runtime } = soaked
  await rest(soaked)
  const heap = await collectedHeapBytes()
  const rt = runtime()
  const bytes = gpuDeviceLedgerOf(rt?.gpu.device)?.snapshot().bytes ?? 0
  let live = 0
  for (const count of Object.values(counter.kinds())) live += count
  const layout = rt?.layout
  const roots: CycleRead['roots'] = [
    layout?.selectionRoots.length ?? 0,
    layout?.rootsLeft ?? 0,
    layout?.ranksEpoch ?? 0,
  ]
  return { ...heap, bytes, live, roots }
}

/** What a phase runs: `cycles` runs of `cycle`, a heap snapshot at its start and end when
 *  `snapshots` (`SNAPSHOTS`). */
export type Cycles = { cycles: number; cycle: () => Promise<void>; snapshots?: boolean }

/** Phase `name`: read, the heap read again back to back — the first its base — for its noise, its
 *  cycles run, each read rested (`cycleReading`), then read again. */
export async function phase(name: string, soaked: Soaked, run: Cycles): Promise<Phase> {
  const start = await reading(soaked)
  const base = await collectedHeapBytes()
  const noise = await heapNoise(base.kept)
  if (run.snapshots) writeSnapshot(SNAPSHOTS, `soak-${name}-start`, 'soak')
  const cycles: CycleRead[] = []
  for (let at = 0; at < run.cycles; at++) {
    await run.cycle()
    cycles.push(await cycleReading(soaked))
  }
  const end = await reading(soaked)
  if (run.snapshots) writeSnapshot(SNAPSHOTS, `soak-${name}-end`, 'soak')
  return { name, base, noise, cycles, start, end }
}

/** Each frame's time of the play, ms, from its draw to its work done on the GPU (`frame`), and its
 *  draw's on the CPU alone (`render`). */
export type PlayTimes = { frame: Float64Array; render: Float64Array }
/** A turn of the play: the median and 95th percentile of its frames' draws on the CPU (`render`),
 *  of the wait for their work on the GPU after (`wait`) and of both (`frame`), ms — a turn slower
 *  than the first told as the CPU's, or the device's. */
export type Turn = Record<'render' | 'wait' | 'frame', [number, number]>

/** The play's turns, each `loop` frames of `times`. */
export function turnsOf({ frame, render }: PlayTimes, loop: number): Turn[] {
  const wait = frame.map((total, at) => total - render[at])
  const spread = (all: Float64Array, from: number): [number, number] => {
    const turn = all.subarray(from, from + loop)
    return [quantileOf(turn, 0.5) ?? NaN, quantileOf(turn, 0.95) ?? NaN]
  }
  const turns: Turn[] = []
  for (let from = 0; from < frame.length; from += loop)
    turns.push({
      render: spread(render, from),
      wait: spread(wait, from),
      frame: spread(frame, from),
    })
  return turns
}
