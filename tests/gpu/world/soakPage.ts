// The page of the soak proof (`soak.gpu.ts`): one world a page opens with `createWorld` on the
// proof's device — a floor, an opaque box, a clear glass and a metal mirror under a sun casting
// its shadow, antialiased over time: the dispose proof's generated subjects in one scene — played
// through three phases, each read at its start and at its end: a long play, the camera on a closed
// loop; the canvas resized from one box to another and back; the page hidden past its delay, the
// world giving its session back (`pageLeave.ts`), then shown, the session opened again. A reading
// rests past the engine's idle holds, drains the device's queue and collects the heap first; it
// reads the session's ledger, the device's live resources by kind from outside the engine
// (`liveResources.ts`), the retire list's backlog and the heap; the heap is read again, collected,
// after each cycle of a phase, so a growth by the cycle is told from a growth once. A mutant
// (`TRILLION3D_SOAK_MUTANT`) adds a leak or a slowdown to every frame of the play, for the proof
// to catch; a folder (`TRILLION3D_SOAK_SNAPSHOTS`) takes each phase's snapshots.
import { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { HIDDEN_RELEASE_MS } from '../../../packages/sdk-browser/src/session/world/pageLeave.ts'
import {
  openEncoder,
  retireBacklog,
} from '../../../packages/sdk-browser/src/gpu/core/frameRetire.ts'
import { gpuDeviceLedgerOf } from '../../../packages/sdk-browser/src/gpu/core/deviceLedger.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import type { Mesh } from '../../../packages/sdk-core/src/world/object/mesh.ts'
import { collectUntil } from '../../../packages/sdk-core/src/runtime/collect.fixture.ts'
import { collectedHeapBytes, heapNoise, writeSnapshot } from '../../kit/device/objectHeap.ts'
import { HALF_PI } from '../../../packages/math/src/constants.ts'
import { quantileOf } from '../../../packages/math/src/scalar/quantile.ts'
import { runOnDevice } from '../../kit/device/deviceProof.ts'
import { countLive } from '../../kit/device/liveResources.ts'
import { keepWorldRuntime } from '../../kit/device/pagesRuntime.ts'
import { compiledFrame } from '../../kit/device/frame.ts'

/** The frames before the play's first reading: two turns of the camera's loop, every pose seen,
 *  every cache and pool grown to what the loop asks, every program compiled. */
const WARM_FRAMES = 600
/** The frames of the play, six turns of the loop, read in `PLAY_CYCLES` cycles of a turn each:
 *  two reads in each third the growth by the cycle compares (`grownByCycle`), so a growth once in
 *  a late cycle — a cache filled late, a table's room doubled — is told from a growth by the turn. */
const PLAY_FRAMES = 1800
const PLAY_CYCLES = 6
/** The frames a turn of the camera's loop takes: the play's first and last turns draw the same
 *  poses, their frame times compared. */
const LOOP_FRAMES = 300
/** The camera's loop: a circle about the scene, at this radius and height, metres. */
const RADIUS = 4
const EYE_HEIGHT = 2
/** The canvas's two CSS boxes, the first the one it opens at; CSS pixels, one image pixel each. */
const SIZES = [
  [320, 240],
  [480, 360],
] as const
/** The resizes read, one box to the other and back, after one that warms both. */
const RESIZES = 20
const FRAMES_PER_SIZE = 30
/** The times the page is hidden and shown, read, after one that warms the reopening. */
const HIDES = 10
const SHOWN_FRAMES = 60
/** Past the page's hidden delay, the time the session's release takes to land. */
const RELEASE_GRACE_MS = 1000
/** Past the idle holds of what the page's frames keep (`holdIdle`, a second): what a burst of
 *  frames kept for itself is let go before a reading, at its start as at its end. The page workers'
 *  hold (ten seconds) is not one of them: the proof runs where no worker is made. */
const REST_MS = 2000
/** The boxes of the cell the edits phase merges and edits, one geometry, one material
 *  (`furnish`); the frames each of its edits draws, past the quiet window a cell merges after
 *  (`QUIET_MS`) and its merge landed; its cycles read, after one that warms them. */
const MEMBERS = 6
const EDIT_FRAMES = 60
const EDITS = 6
/** The mutant the proof runs with, none by default (`mutate`). */
const MUTANT = process.env.TRILLION3D_SOAK_MUTANT ?? null
/** The folder each phase writes a heap snapshot into after its start's and its end's readings,
 *  `soak-<phase>-<start|end>.heapsnapshot`; none by default. */
const SNAPSHOTS = process.env.TRILLION3D_SOAK_SNAPSHOTS ?? null

type World = ReturnType<typeof createWorld>
type Soaked = {
  world: World
  canvas: HTMLCanvasElement
  device: GPUDevice
  counter: ReturnType<typeof countLive>
  runtime: ReturnType<typeof keepWorldRuntime>
}

/** What a phase's start or end reads: the session ledger's bytes and allocations, the device's
 *  live resources by kind and by label, the destroyed ones something still reaches once the
 *  collector ran (`countLive().reached`), the heap in use after a collection — its objects,
 *  compiled code left out, and in all (`heapBytes`) —, the retire list. */
export type Reading = {
  bytes: number
  allocations: number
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
export type Phase = {
  name: string
  base: Cycle
  noise: number
  cycles: Cycle[]
  start: Reading
  end: Reading
}
/** What the page reads: the phases, the 95th percentile of the play's first and last turns'
 *  frame times (ms), the live resources while each hide held the page hidden, the canvas widths
 *  the resizes reached, and the mutant run. */
export type Soak = {
  phases: Phase[]
  p95: { first: number; last: number }
  turns: Turn[]
  hidden: number[]
  widths: number[]
  sizes: typeof SIZES
  mutant: string | null
}

/** Each frame's time of the play, ms, from its draw to its work done on the GPU (`frame`), and its
 *  draw's on the CPU alone (`render`). */
type PlayTimes = { frame: Float64Array; render: Float64Array }
/** A turn of the play: the median and 95th percentile of its frames' draws on the CPU (`render`),
 *  of the wait for their work on the GPU after (`wait`) and of both (`frame`), ms — a turn slower
 *  than the first told as the CPU's, or the device's. */
export type Turn = Record<'render' | 'wait' | 'frame', [number, number]>

/** The play's turns, each `LOOP_FRAMES` frames of `times`. */
function turnsOf({ frame, render }: PlayTimes): Turn[] {
  const wait = frame.map((total, at) => total - render[at])
  const spread = (all: Float64Array, from: number): [number, number] => {
    const turn = all.subarray(from, from + LOOP_FRAMES)
    return [quantileOf(turn, 0.5) ?? NaN, quantileOf(turn, 0.95) ?? NaN]
  }
  const turns: Turn[] = []
  for (let from = 0; from < PLAY_FRAMES; from += LOOP_FRAMES)
    turns.push({
      render: spread(render, from),
      wait: spread(wait, from),
      frame: spread(frame, from),
    })
  return turns
}

/** What the mutants keep: a leak is held for good. */
const kept: unknown[] = []

/** The mutant `MUTANT` at frame `at` of the play: `buffer` makes a buffer the session's ledger
 *  counts and never destroys it, `closure` keeps a closure, `bytes` keeps 256 bytes behind a typed
 *  array, which the heap's objects read as its header alone, `slow` spends 2 µs more than the frame
 *  before; `encoder` holds an encoder open from the play's start (`play`), which every resource
 *  retired after it waits on. */
function mutate({ runtime }: Soaked, at: number) {
  if (MUTANT === 'buffer')
    kept.push(
      runtime()!.gpu.device!.createBuffer({
        label: 'soak mutant',
        size: 256,
        usage: GPUBufferUsage.UNIFORM,
      }),
    )
  else if (MUTANT === 'closure') kept.push(() => at)
  else if (MUTANT === 'bytes') kept.push(new Uint8Array(256))
  else if (MUTANT === 'slow') {
    const until = performance.now() + 0.002 * at
    while (performance.now() < until);
  }
}

/** The canvas's CSS box, which a world its page leads follows before each frame. */
const boxed = (canvas: HTMLCanvasElement, [width, height]: readonly [number, number]) =>
  Object.assign(canvas, { css: { width, height } })

/** The time the last frame's `render` took on the CPU, ms: the play keeps it beside the frame's. */
let rendered = 0

/** One frame from the pose `at` of the camera's loop, at an animation frame no compile is in
 *  flight at (`compiledFrame`), the mutant run in it during the play: its time, ms, from the draw
 *  to its work done on the GPU; the draw's own in `rendered`. */
async function frameAt(soaked: Soaked, at: number, play = false) {
  const { world, device } = soaked
  await compiledFrame(device)
  const turn = (2 * Math.PI * at) / LOOP_FRAMES
  world.camera.position.set(RADIUS * Math.cos(turn), EYE_HEIGHT, RADIUS * Math.sin(turn))
  world.camera.lookAt(0, 0.4, 0)
  world.camera.updateMatrixWorld(true)
  const start = performance.now()
  world.render()
  rendered = performance.now() - start
  if (play && MUTANT) mutate(soaked, at)
  await device.queue.onSubmittedWorkDone()
  return performance.now() - start
}

/** What the world holds now, read once it rested and the device's queue drained: the destroyed
 *  resources the collector let go are dropped from the count's watch (`reachable`) before the heap
 *  is read, so the proof's own instrument keeps none of them; the heap is read before the counts,
 *  which the reading then holds. */
async function reading({ device, counter, runtime }: Soaked): Promise<Reading> {
  await new Promise((done) => setTimeout(done, REST_MS))
  await counter.settled()
  await collectUntil(() => counter.reachable() === 0)
  const heap = await collectedHeapBytes()
  const ledger = gpuDeviceLedgerOf(runtime()?.gpu.device)?.snapshot()
  return {
    bytes: ledger?.bytes ?? 0,
    allocations: ledger?.live ?? 0,
    kinds: counter.kinds(),
    labels: counter.labels(),
    reached: counter.reached(),
    ...heap,
    backlog: retireBacklog(device),
  }
}

/** What a phase runs: `cycles` runs of `cycle`, a heap snapshot at its start and end when
 *  `snapshots` (`SNAPSHOTS`). */
type Cycles = { cycles: number; cycle: () => Promise<void>; snapshots?: boolean }

/** Phase `name`: read, the heap read again back to back — the first its base — for its noise, its
 *  cycles run, the heap collected and read after each, then read again. */
async function phase(name: string, soaked: Soaked, run: Cycles): Promise<Phase> {
  const start = await reading(soaked)
  const base = await collectedHeapBytes()
  const noise = await heapNoise(base.kept)
  if (run.snapshots) writeSnapshot(SNAPSHOTS, `soak-${name}-start`, 'soak')
  const cycles: Cycle[] = []
  for (let at = 0; at < run.cycles; at++) {
    await run.cycle()
    await collectUntil(() => soaked.counter.reachable() === 0)
    cycles.push(await collectedHeapBytes())
  }
  const end = await reading(soaked)
  if (run.snapshots) writeSnapshot(SNAPSHOTS, `soak-${name}-end`, 'soak')
  return { name, base, noise, cycles, start, end }
}

/** The page shown or hidden, as a browser tells it. */
function shown(visible: boolean) {
  Object.assign(document, { visibilityState: visible ? 'visible' : 'hidden', hidden: !visible })
  document.dispatchEvent(new Event('visibilitychange'))
}

/** The page hidden past its delay — the live resources then kept in `hidden` —, then shown: the
 *  session opened again and drawn. */
async function hideAndShow(soaked: Soaked, hidden: number[]) {
  shown(false)
  await new Promise((done) => setTimeout(done, HIDDEN_RELEASE_MS + RELEASE_GRACE_MS))
  await soaked.counter.settled()
  const kinds = soaked.counter.kinds()
  hidden.push(kinds.buffer + kinds.texture + kinds.querySet)
  shown(true)
  await soaked.world.awaitPages()
  for (let at = 0; at < SHOWN_FRAMES; at++) await frameAt(soaked, at)
}

/** The canvas taken to the second box and back, drawn at each: the width it reached kept in
 *  `widths`. */
async function resizeAndBack(soaked: Soaked, widths: number[]) {
  for (const size of [SIZES[1], SIZES[0]]) {
    boxed(soaked.canvas, size)
    for (let at = 0; at < FRAMES_PER_SIZE; at++) await frameAt(soaked, at)
    widths.push(soaked.world.canvas.width)
  }
}

/** A cycle of the play: its `PLAY_FRAMES / PLAY_CYCLES` frames on the loop from frame `from`, each
 *  timed into `times`, the mutant run in each. */
async function play(soaked: Soaked, times: PlayTimes, from: number) {
  const { device } = soaked
  if (MUTANT === 'encoder' && from === 0)
    kept.push(openEncoder(device, () => device.createCommandEncoder()))
  const to = from + PLAY_FRAMES / PLAY_CYCLES
  for (let at = from; at < to; at++) {
    times.frame[at] = await frameAt(soaked, at, true)
    times.render[at] = rendered
  }
}

/** The world, its scene and its sun, and the boxes of a cell behind them: one geometry, one material
 *  side by side, merged in one cell once quiet; they are returned. */
function furnish(world: World) {
  const paint = (color: string) => material.meshStandard({ color })
  const floor = object.mesh(geometry.plane(12, 12), paint('#808080'))
  floor.rotation.x = -HALF_PI
  const box = object.mesh(geometry.box(0.8, 0.8, 0.8), paint('#c08040'))
  box.position.set(-1.2, 0.4, 0)
  const clear = { color: '#ffffff', roughness: 0.05, transmission: 1, thickness: 0.1, ior: 1.5 }
  const glass = object.mesh(geometry.box(1.2, 1.2, 0.1), material.meshPhysical(clear))
  glass.position.set(0, 0.6, 0.8)
  const polished = { color: '#ffffff', metalness: 1, roughness: 0.04 }
  const mirror = object.mesh(geometry.sphere(0.5, 32, 16), material.meshStandard(polished))
  mirror.position.set(1.2, 0.5, 0)
  const sun = light.directional({ intensity: 3, position: [3, 8, 5], castShadow: true })
  world.scene.add(sun, light.hemisphere({ intensity: 0.6 }), floor, box, glass, mirror)
  const shape = geometry.box(0.3, 0.3, 0.3),
    grey = paint('#8a8f99')
  return Array.from({ length: MEMBERS }, (_, k) => {
    const member = object.mesh(shape, grey)
    member.position.set(-1.25 + 0.5 * k, 0.15, -2)
    world.scene.add(member)
    return member
  })
}

/** One cycle of edits, each drawn for `EDIT_FRAMES` from the loop's first pose: a box of the cell
 *  moved a hair and back, the cell merged again each time; another hidden and shown, volatile in
 *  its cell from then on, drawn beside its merged mesh; and a mesh of a geometry and a material of
 *  its own added and removed, its pages joined to the catalogue then let go. */
async function editCycle(soaked: Soaked, members: Mesh[]) {
  const settle = async () => {
    for (let at = 0; at < EDIT_FRAMES; at++) await frameAt(soaked, 0)
  }
  const moved = members[MEMBERS - 1],
    x = moved.position.x
  moved.position.x = x - 0.01
  await settle()
  moved.position.x = x
  await settle()
  members[0].visible = false
  await settle()
  members[0].visible = true
  await settle()
  const added = object.mesh(
    geometry.sphere(0.2, 16, 8),
    material.meshStandard({ color: '#40a0c0' }),
  )
  added.position.set(0, 0.2, -1.2)
  soaked.world.scene.add(added)
  await settle()
  soaked.world.scene.remove(added)
  await settle()
}

/** The four phases on `soaked`, read into `result`; `members`, the boxes of the cell it edits. */
async function soak(soaked: Soaked, members: Mesh[], result: Partial<Soak>) {
  const phases: Phase[] = (result.phases = [])
  const times = { frame: new Float64Array(PLAY_FRAMES), render: new Float64Array(PLAY_FRAMES) }
  for (let at = 0; at < WARM_FRAMES; at++) await frameAt(soaked, at)
  let played = 0
  const cycle = () => play(soaked, times, (played++ * PLAY_FRAMES) / PLAY_CYCLES)
  phases.push(await phase('play', soaked, { cycles: PLAY_CYCLES, cycle, snapshots: true }))
  const p95 = (from: number) =>
    quantileOf(times.frame.subarray(from, from + LOOP_FRAMES), 0.95) ?? NaN
  result.p95 = { first: p95(0), last: p95(PLAY_FRAMES - LOOP_FRAMES) }
  result.turns = turnsOf(times)
  await editCycle(soaked, members)
  const edits = { cycles: EDITS, cycle: () => editCycle(soaked, members), snapshots: true }
  phases.push(await phase('edits', soaked, edits))
  const widths: number[] = (result.widths = [])
  await resizeAndBack(soaked, widths)
  const resized = { cycles: RESIZES, cycle: () => resizeAndBack(soaked, widths), snapshots: true }
  phases.push(await phase('resize', soaked, resized))
  const hidden: number[] = (result.hidden = [])
  await hideAndShow(soaked, hidden)
  const hides = { cycles: HIDES, cycle: () => hideAndShow(soaked, hidden), snapshots: true }
  phases.push(await phase('hidden', soaked, hides))
}

/** Opens the world on the proof's device and soaks it (`soak`). */
export const run = () =>
  runOnDevice<Soak>(async (device, _events, result) => {
    result.mutant = MUTANT
    result.sizes = SIZES
    const counter = countLive(device)
    const runtime = keepWorldRuntime()
    const canvas = boxed(document.createElement('canvas'), SIZES[0])
    document.body.append(canvas)
    const world = createWorld(canvas, {
      ...{ device, interactive: false, pixelRatio: 1, renderScale: 1 },
      ...{ temporalAntialiasing: true, fixedTimeStep: 1000 / 60 },
    })
    // A reader of the frame's time open throughout, as a stats panel keeps one: every session
    // times its images from its first, so each reading finds its session's GPU timer made — where
    // the timer is made at the first image the pace samples, which a session shown for a few
    // frames reached or not, a start and an end then holding it or not.
    let time: { close(): void } | undefined
    try {
      await world.ready
      time = await world.diagnostic.time.open()
      const members = furnish(world)
      await world.awaitPages()
      await soak({ world, canvas, device, counter, runtime }, members, result)
    } finally {
      time?.close()
      world.dispose()
      canvas.remove()
    }
  })
