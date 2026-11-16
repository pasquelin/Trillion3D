// A paused world's view settles: what moves by the world's time alone — a surface's or a fog
// volume's graph, a decal's, a heterogeneous volume that plays, the exposure's adaptation — asks no
// image while that time stands, and
// asks one again once it moves; a graph on the real time (`ignorePause`) draws each image all the
// same. The hold reads the world's time now against the time the view's last image was drawn at.
import '../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { holdWebgpuFrame } from './hold.ts'
import { establishedRt, keptImage } from './hold.fixture.ts'
import { states as volumeStates } from '../../modules/volumes/kit.fixture.ts'
import { viewKey } from '../backend/state/viewKey.ts'
import {
  WORLD_TIME,
  clockMoves,
  clocksReadBy,
  timeReadOf,
  worldTimeMoved,
} from '../../materials/graph/clocks.ts'
import { STANDING_ASKS } from '../../diagnostic/why/names.ts'
import { compileGraph } from '../../materials/graph/compile.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { COLOR_SAMPLE_WGSL } from '../../materials/virtual/wgsl.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { families } from '../../session/host/families.ts'

// The heterogeneous volumes' code, arrived as its family brings it: the hold asks it whether a
// volume a view placed plays on (`slotDrawsAgain`), and none while it is absent.
await families.volumes.load()

/** What a graph that reads the real time reads (`timeReadOf`). */
const REAL_TIME = timeReadOf({ time: false, realTime: true })

/** What moves by the world's time, each set on a runtime, and the reason it draws by. */
const WORLD_TIMED = {
  graphsAnimated: (rt: WebgpuPagesRuntime) => void (rt.vis.graphsAnimated = WORLD_TIME),
  fogVolumeAnimated: (rt: WebgpuPagesRuntime) =>
    void (rt.gpu.fogVolume = { gpu: { animated: WORLD_TIME } } as never),
  heterogeneousVolumesPlaying: (rt: WebgpuPagesRuntime) =>
    void volumeStates.set(viewKey(rt.gpu), { animated: WORLD_TIME } as never),
  exposure: (rt: WebgpuPagesRuntime) => {
    rt.run.diagnostic = 'beauty'
    rt.gpu.exposure = { moving: true, changed: () => false } as never
  },
}

/** A view of a world paused at 2 s, established with its images drawn at that time (`keptImage`);
 *  `clock`, the world's time in its slot. */
function worldAt(start: (rt: WebgpuPagesRuntime) => void) {
  const clock = Float64Array.of(2)
  const made = establishedRt((rt) => {
    start(rt)
    rt.context.worldClock = clock
  })
  return { ...made, clock }
}

test('a paused world’s view settles through what moves by its time, and is drawn again once the time moves', () => {
  for (const [name, start] of Object.entries(WORLD_TIMED)) {
    const { rt, device, clock } = worldAt(start)
    for (let frame = 0; frame < 3; frame++)
      assert.equal(holdWebgpuFrame(rt, device), true, `${name}: held while the world is paused`)
    clock[0] = 2.016
    assert.equal(holdWebgpuFrame(rt, device), false, `${name}: drawn once its time moved`)
    assert.equal(rt.run.drawnBecause, name)
  }
})

test('a still view of a playing heterogeneous volume is drawn at each image while the world’s time runs', () => {
  const { rt, device, clock } = worldAt(WORLD_TIMED.heterogeneousVolumesPlaying)
  for (let frame = 0; frame < 4; frame++) {
    clock[0] += 0.016
    assert.equal(holdWebgpuFrame(rt, device), false, `image ${frame} drawn: its time runs`)
    assert.equal(rt.run.drawnBecause, 'heterogeneousVolumesPlaying')
    // The image drawn: its time stamped, the frame kept (`keptImage`, `../render/gpuCut.ts`).
    keptImage(rt)
  }
})

test('a graph on the real time (`ignorePause`) draws each image of a paused world', () => {
  const { rt, device } = worldAt(() => {})
  rt.vis.graphsAnimated = REAL_TIME
  for (let frame = 0; frame < 3; frame++) {
    assert.equal(holdWebgpuFrame(rt, device), false, 'drawn: its clock runs')
    assert.equal(rt.run.drawnBecause, 'graphsAnimated')
  }
})

test('a paused world’s exposure whose settings changed is still drawn, for its settings alone', () => {
  let changed = false
  const { rt, device } = worldAt((made) => {
    made.run.diagnostic = 'beauty'
    made.gpu.exposure = { moving: true, changed: () => changed } as never
  })
  assert.equal(holdWebgpuFrame(rt, device), true, 'paused mid-adaptation: held')
  changed = true
  assert.equal(holdWebgpuFrame(rt, device), false)
  assert.equal(rt.run.drawnBecause, 'finishing', 'its settings, not its adaptation')
})

test('a running world’s exposure that adapts is drawn for it, its settings’ test, which lists the curves anew, left aside', () => {
  let tested = 0
  const { rt, device, clock } = worldAt((made) => {
    made.run.diagnostic = 'beauty'
    made.gpu.exposure = {
      moving: true,
      changed: () => {
        tested++
        return false
      },
    } as never
  })
  tested = 0
  clock[0] = 2.016
  assert.equal(holdWebgpuFrame(rt, device), false)
  assert.equal(rt.run.drawnBecause, 'exposure')
  assert.equal(tested, 0, 'its settings not tested while it adapts')
})

test('what reads a clock moves where that clock moved: the real one always, the world’s since the view’s last image, neither while a reference stands them', () => {
  const now = Float64Array.of(1)
  const rt = {
    context: { worldClock: now } as { worldClock?: Float64Array },
    run: { drawnTime: 1, gate: { hold: { asks: {} } } },
  } as unknown as Parameters<typeof clockMoves>[0]
  assert.equal(clockMoves(rt, 0), false, 'nothing read')
  assert.equal(clockMoves(rt, WORLD_TIME), false, 'the world’s time stands')
  assert.equal(clockMoves(rt, REAL_TIME), true)
  assert.equal(clockMoves(rt, WORLD_TIME | REAL_TIME), true)
  now[0] = 1.5
  assert.equal(clockMoves(rt, WORLD_TIME), true, 'the world’s time moved')
  ;(rt.run.gate as { hold: { asks: unknown } }).hold.asks = STANDING_ASKS
  assert.equal(clockMoves(rt, WORLD_TIME | REAL_TIME), false, 'a reference stands both')
  // No world: its time is the wall clock, which always moves; before the view's first image, too.
  rt.context.worldClock = undefined
  assert.equal(worldTimeMoved(rt), true)
  rt.context.worldClock = now
  rt.run.drawnTime = NaN
  assert.equal(worldTimeMoved(rt), true)
})

test('a `time` node reads the world’s time, or the real one with `ignorePause`, each told apart', () => {
  const read = (ignorePause: boolean) => {
    const g = material.graph('surface')
    g.output('emissive', g.sine(g.time(undefined, ignorePause), 2))
    return compileGraph(g, { sample: COLOR_SAMPLE_WGSL, derivatives: 'neighbours' }).uses
  }
  assert.deepEqual([read(false).time, read(false).realTime], [true, false])
  assert.deepEqual([read(true).time, read(true).realTime], [false, true])
  assert.deepEqual([timeReadOf(read(false)), timeReadOf(read(true))], [WORLD_TIME, REAL_TIME])
  assert.equal(timeReadOf(undefined), 0, 'no graph reads none')
  // Several graphs read every clock any of them reads (`clocksReadBy`).
  const usesOf = (ignorePause: boolean | undefined) =>
    ignorePause === undefined ? undefined : read(ignorePause)
  assert.equal(clocksReadBy([false, undefined, true], usesOf), WORLD_TIME | REAL_TIME)
  assert.equal(clocksReadBy([true, true], usesOf), REAL_TIME)
  assert.equal(clocksReadBy(undefined, usesOf), 0, 'no item reads none')
})
