import assert from 'node:assert/strict'
import { test } from 'node:test'
import { COUNTS, type Counts } from '../capture/captureGpu.ts'
import type { FrameRecord } from '../capture/frames.ts'
import { emptyWork } from '../passes/passWorkHooks.ts'
import { benchPasses, droppedPasses, passTotals } from '../passes/benchPasses.ts'
import type { NotWhole } from '../capture/frameGpu.ts'
import { countsPerFrame, passKey, passTimes, roundNumbers, spread } from './summary.ts'
import { heldCell, heldEmpty, heldOf, heldText, programsOf } from './reportText.ts'

const counts = (submits: number) =>
  ({ ...Object.fromEntries(COUNTS.map((key) => [key, 0])), submits }) as Counts

const frame = (gpuMs: number, sample: FrameRecord['sample'] = null): FrameRecord => ({
  drawn: true,
  frame: null,
  gpu: {
    passes: [
      {
        label: 'Trillion3D temporal antialiasing',
        kind: 'render',
        ms: gpuMs,
        spanMs: gpuMs,
        gapMs: 0,
        beginMs: 0,
        state: 'ok',
        dropped: null,
        work: emptyWork(),
      },
    ],
    unionMs: gpuMs,
    gapMs: 0,
    windowMs: gpuMs,
    notWhole: null,
  },
  cpuMs: 2,
  wallMs: gpuMs,
  loopMs: 1,
  counts: counts(1),
  engineCpuMs: 1,
  engineGpuMs: gpuMs - 1,
  sample,
  counters: {},
  heldOn: null,
  programs: [],
})

/** The engine's sample of image `frameNumber`: its passes' own times, and the device's idle before
 *  it the engine published with it. */
const sample = (frameNumber: number, passes: [string, number][], idleMs: number | null = null) => ({
  frame: frameNumber,
  totalMs: null,
  passes: passes.map(([name, ownMs]) => ({ name, gpuMs: ownMs + 1, ownMs })),
  idleMs,
})

test('a spread reads the median, the 95th percentile and the extremes, ignoring what is not a number', () => {
  assert.deepEqual(spread([3, 1, 2, Number.NaN]), {
    median: 2,
    p95: 3,
    min: 1,
    max: 3,
    n: 3,
    mean: 2,
    iqr: 2,
    std: Math.sqrt(2 / 3),
  })
  assert.equal(spread([Number.NaN]), null)
})

test('a pass’s batches are one pass, and the engine’s prefix is left out', () => {
  assert.equal(passKey('pagedShadow.render.raster 12'), 'pagedShadow.render.raster *')
  assert.equal(passKey('Trillion3D temporal antialiasing'), 'temporal antialiasing')
  // A material class's shading keeps its key: one row a class.
  assert.equal(passKey('Trillion3D material shading 7'), 'material shading 7')
})

test('passes are timed once per sampled image, by their own time, absent ones as zero', () => {
  const a = sample(10, [
    ['Trillion3D temporal antialiasing', 3],
    ['pagedShadow.render.raster 1', 1],
    ['pagedShadow.render.raster 2', 1],
  ])
  const b = sample(11, [['Trillion3D temporal antialiasing', 5]])
  // The first sample is read by two frames: it counts once.
  const times = passTimes([frame(10, a), frame(10, a), frame(12, b)])
  assert.equal(times.samples, 2)
  const raster = times.passes.find((pass) => pass.name === 'pagedShadow.render.raster *')!
  assert.deepEqual([raster.min, raster.max, raster.stage], [0, 2, 'shadows'])
  assert.equal(times.passes[0].name, 'temporal antialiasing')
})

test("the engine's idle before its sampled images is read once a sample, as last corrected, a zero kept; with none published it is absent, never 0", () => {
  const idle = roundNumbers([
    // The first of a pair: no image before it timed whole.
    frame(10, sample(12, [], null)),
    frame(10, sample(13, [], 0.5)),
    // Read again, the work between the images timed since taken off its gap.
    frame(10, sample(13, [], 0.25)),
    frame(10, sample(25, [], 0)),
    frame(10, sample(37, [], 0.75)),
    // A frame that drew nothing is no image's.
    { ...frame(10, sample(49, [], 9)), drawn: false },
  ]).engineGpuIdleMs!
  assert.deepEqual([idle.n, idle.median, idle.min, idle.max], [3, 0.25, 0, 0.75])
  const none = (frames: FrameRecord[]) => roundNumbers(frames).engineGpuIdleMs
  assert.equal(none([frame(10, sample(12, [])), frame(10, sample(24, []))]), null, 'no pair')
  assert.equal(none([frame(10), frame(10)]), null, 'no sample: no `timestamp-query`')
})

test('a segment counts the frames over twice its median as hitches', () => {
  const round = roundNumbers([frame(10), frame(10), frame(11), frame(40)])
  assert.equal(round.gpuMs?.median, 10)
  assert.deepEqual(round.hitchFrames, [3])
  const made = { pipelinesMade: 0, buffersMade: 0, bufferBytesMade: 0, texturesMade: 0 }
  assert.deepEqual(
    round.hitches,
    [{ frame: 3, wallMs: 40, cpuMs: 2, gpuMs: 40, ...made, writtenBytes: 0, submits: 1 }],
    'the hitch with what it made and sent',
  )
  assert.equal(round.heldFrom, null)
  assert.equal(roundNumbers([frame(10), { ...frame(10), drawn: false }]).heldFrom, 1)
  assert.equal(round.worstGpuMs, 40)
  assert.equal(round.cpuMs?.median, 2)
  assert.equal(countsPerFrame([frame(10)]).submits, 1)
})

test('a segment counts its frames held empty by answer, flags them, and lists the programs asked in it', () => {
  const held = (heldOn: string) => ({ ...frame(10), heldOn })
  const round = roundNumbers([
    { ...frame(10), programs: ['a', 'b'] },
    held('pipelines'),
    held('targets in flight'),
    { ...held('pipelines'), programs: ['a'] },
    frame(10),
  ])
  assert.deepEqual(round.heldEmpty, { pipelines: 2, 'targets in flight': 1 })
  assert.deepEqual(round.programsAsked, ['a', 'b', 'a'])
  assert.deepEqual(roundNumbers([frame(10)]).heldEmpty, {}, 'none held: an empty table')
  assert.equal(heldText(round.heldEmpty), '3 (pipelines 2, targets in flight 1)')
  assert.equal(heldText({}), '0')
  const segment = (byPlay: Record<string, number>[]) =>
    ({ heldEmpty: byPlay }) as unknown as Parameters<typeof heldEmpty>[0]
  assert.equal(heldEmpty(segment([{}, round.heldEmpty])), true, 'one play held: flagged')
  assert.equal(heldEmpty(segment([{}, {}])), false)
  // A run file older than the field: none on the segment, or none in a play merged from one.
  assert.equal(heldEmpty(segment(undefined as never)), false, 'a run file older: none held')
  assert.equal(heldEmpty(segment([undefined as never])), false, 'a play older, merged: none held')
  // A play merged from an older run file counted nothing: printed `?`, never a measured `0`.
  const merged = {
    heldEmpty: [undefined, round.heldEmpty],
    programsAsked: [undefined, ['a']],
  } as unknown as Parameters<typeof heldEmpty>[0]
  assert.deepEqual(heldOf(merged).map(heldCell), ['?', '3 (pipelines 2, targets in flight 1)'])
  assert.deepEqual(programsOf(merged), [undefined, ['a']], 'its programs: not recorded, not none')
  assert.deepEqual(programsOf(segment(undefined as never)), [], 'a run file older: no play')
})

test('a segment lists the passes its union left out, by label and reason, and sums the passes', () => {
  const left = (reason: 'no-work' | 'no-stamp'): FrameRecord => {
    const one = frame(10)
    one.gpu!.passes.push({
      ...one.gpu!.passes[0],
      label: 'Trillion3D motion blur',
      kind: 'compute',
      ms: 0,
      spanMs: 0,
      dropped: reason,
    })
    return one
  }
  const frames = [left('no-work'), left('no-work'), frame(10), left('no-stamp')]
  assert.deepEqual(droppedPasses(frames), [
    { label: 'motion blur', reason: 'no-work', frames: 2 },
    { label: 'motion blur', reason: 'no-stamp', frames: 1 },
  ])
  // The booked times added, which the report prints beside the frame time (`sumMs`).
  assert.equal(passTotals(frames)?.bookedMs, 10)
})

test('the bench timer reads every pass of each frame by label, its batches as one, absent ones as zero', () => {
  const passes = benchPasses([
    frame(4),
    {
      ...frame(6),
      gpu: {
        passes: [
          {
            label: 'pagedShadow.render.raster 3',
            kind: 'render',
            ms: 2,
            spanMs: 2,
            gapMs: 0,
            beginMs: 0,
            state: 'ok',
            dropped: null,
            work: { ...emptyWork(), invocations: 100, boundBytes: 1000 },
          },
          {
            label: 'pagedShadow.render.raster 4',
            kind: 'render',
            ms: 4,
            spanMs: 4,
            gapMs: 0.5,
            beginMs: 2,
            state: 'ok',
            dropped: null,
            work: { ...emptyWork(), invocations: 100, boundBytes: 1000 },
          },
        ],
        unionMs: 6,
        gapMs: 0.5,
        windowMs: 6.5,
        notWhole: null,
      },
    },
    // A frame holding a pass the engine timed whose timestamps the bench could not read is left out.
    { ...frame(9), gpu: { ...frame(9).gpu!, notWhole: { cause: 'engine' } } },
  ])
  const rasters = passes.filter((pass) => pass.name === 'pagedShadow.render.raster *')
  assert.equal(rasters.length, 1)
  assert.deepEqual([rasters[0].min, rasters[0].max, rasters[0].stage], [0, 6, 'shadows'])
  assert.equal(passes.find((pass) => pass.name === 'temporal antialiasing')!.n, 2)
  assert.deepEqual(
    [rasters[0].encoded.invocations, rasters[0].encoded.boundBytes],
    [100, 1000],
    'the encoded work is read per frame, batches added',
  )
  assert.equal(
    rasters[0].waitMs,
    0,
    'the wait before a pass (nearest rank of 0 and 0.5) is its own',
  )
})

test('a frame not read whole is left out of the GPU time and counted by why; its timers still count', () => {
  /** A frame whose one pass the timer lost, `notWhole` why it is not whole. */
  const lost = (notWhole: NotWhole | null): FrameRecord => {
    const { gpu, ...rest } = frame(40)
    const passes = gpu!.passes.map((pass) => ({ ...pass, state: 'lost' as const }))
    return { ...rest, gpu: { ...gpu!, passes, notWhole } }
  }
  const half = lost({ cause: 'half', pass: 'Trillion3D temporal antialiasing' })
  const engine: FrameRecord = {
    ...frame(9),
    gpu: { ...frame(9).gpu!, notWhole: { cause: 'engine' } },
  }
  const full: FrameRecord = {
    ...frame(8),
    gpu: { ...frame(8).gpu!, notWhole: { cause: 'capacity', untimed: 1 } },
  }
  const round = roundNumbers([frame(10), half, half, engine, full])
  assert.equal(round.gpuMs?.median, 10, 'the frame read whole alone')
  assert.deepEqual(round.notWhole, {
    capacity: 1,
    engine: 1,
    half: { 'temporal antialiasing': 2 },
  })
  assert.equal(roundNumbers([half]).gpuMs, null, 'no frame read whole: no GPU time')
  const [antialiasing] = benchPasses([frame(10), lost(null), half])
  assert.deepEqual(
    [antialiasing.n, antialiasing.lost],
    [2, 2],
    'its times over the frames read whole, its lost timer over every frame drawn',
  )
})
