// What the timer's sample hands the render-scale controller (`timing.ts`): the dynamic resolution's
// settings now, the image's GPU busy time when every pass that ran was read, none when a pass's pair
// could not be read, the views drawn beside the main one included; the time of the main view's
// visibility passes and of the shadow raster's, whether or not a budget asks for them; and whether the
// image was drawn as one of the frame pace's paced frames.
import test from 'node:test'
import assert from 'node:assert/strict'
import { MS, timedDevice } from '../../diagnostic/time/gpu/imageTimer.fixture.ts'
import { prepareGpuTiming } from './timing.ts'
import { createWebgpuTimingState } from '../backend/state/timing.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import {
  SURFACE_COLOUR_PASS,
  RASTER_IDENTIFIERS_PASS,
  PAGED_SHADOW_PASS_PREFIX,
} from '../../diagnostic/time/stage/passLabels.ts'
import { NO_TIMING } from '../scale/dynamicResolution.ts'
import { plant } from '../../../../../tests/kit/fakeDevice/fakeBuffers.ts'

/** What the controller was handed by an image whose passes the device timed at `pairs` (ms), each
 *  labelled by `labels`: its GPU time, its edge scale's time, and whether it was drawn paced.
 *  `edgeBudgetMs`: the budget the cut was given; `beside`, the GPU time a view drawn beside the main
 *  one cost; `context`, the settings of the session; `recorded`, what the sample recorded of the
 *  image beside its number and scale. */
async function observed(
  pairs: [bigint, bigint][],
  labels: string[] = [],
  edgeBudgetMs = 0,
  beside = 0,
  context: object = {},
  pagedShadowBudgetMs = 0,
  recorded: object = {},
) {
  const f = timedDevice(),
    seen: (number | null)[] = [],
    edge: number[] = [],
    pagedShadow: number[] = [],
    paced: (boolean | undefined)[] = [],
    rules: Record<string, unknown> = {}
  // The main view drawn, alone: its scale the world's controller, automatic — the timer samples
  // for it, and the controller consumes the samples of its own cadence alone (`controllerEvery`).
  const main = {
    scale: {
      bounds: { auto: true },
      edge: { budgetMs: edgeBudgetMs },
      pagedShadow: { budgetMs: pagedShadowBudgetMs },
      rules,
      observe: (
        gpuMs: number | null,
        _scale: number,
        _steered: boolean,
        edgeMs: number,
        pagedShadowMs: number,
        drawnPaced?: boolean,
      ) => {
        seen.push(gpuMs)
        edge.push(edgeMs)
        pagedShadow.push(pagedShadowMs)
        paced.push(drawnPaced)
      },
    },
  }
  const view = { every: 2, timing: { lastGpuFrameMs: beside } }
  const rt = {
    timing: createWebgpuTimingState(),
    views: { main, active: main, persistent: beside ? [view] : [] },
    diag: { traceEnabled: false, engineDiagnostic() {} },
    bounce: {},
    context,
  } as unknown as WebgpuPagesRuntime
  prepareGpuTiming(rt, f.device)
  const timing = rt.timing.gpuTiming!
  const encoder = timing.createEncoder(1)
  pairs.forEach((_, i) => encoder.beginComputePass({ label: labels[i] ?? 'pass' }).end())
  encoder.finish()
  plant(
    f.buffers[1],
    0,
    pairs.flatMap(([begin, end]) => [begin * MS, end * MS]),
  )
  timing.submitted(encoder, { frame: 1, renderScale: 1, ...recorded })
  await timing.flush()
  timing.dispose()
  return { seen, edge, pagedShadow, paced, rules }
}

const TWO_PASSES: [bigint, bigint][] = [
  [1n, 3n],
  [4n, 9n],
]

for (const [name, passes, seen] of [
  [
    'the controller reads the busy time of an image whose every pass was read',
    [
      [1n, 3n],
      [4n, 7n],
    ],
    [6],
  ],
  [
    'an image with a pass whose timestamps cannot be read hands no time',
    [
      [1n, 3n],
      [4n, 0n],
    ],
    [null],
  ],
] as [string, [bigint, bigint][], (number | null)[]][])
  test(name, async () => assert.deepEqual((await observed(passes)).seen, seen))

test('the controller is handed the views drawn beside the main one in the busy time, over their frames', async () => {
  const { seen } = await observed(TWO_PASSES, [], 0, 6)
  assert.deepEqual(
    seen,
    [8 + 6 / 2],
    "the submission's span, 1 to 9 ms, and a view's image over its frames",
  )
})

test('the controller is handed the time of the main view’s visibility passes alone, whether or not the cut has a budget', async () => {
  const labels = [RASTER_IDENTIFIERS_PASS, SURFACE_COLOUR_PASS]
  assert.deepEqual(
    (await observed(TWO_PASSES, labels, 10)).edge,
    [2],
    'the raster, not the lighting',
  )
  assert.deepEqual((await observed(TWO_PASSES, labels, 10, 6)).edge, [2], 'no view beside')
  assert.deepEqual((await observed(TWO_PASSES, labels, 0)).edge, [2], 'no budget: measured too')
  assert.deepEqual((await observed(TWO_PASSES, [], 10)).edge, [NO_TIMING], 'no pass of the block')
})

test('with a shadow time budget the controller is handed the time of the shadow raster, from its first pass to its last', async () => {
  const labels = [`${PAGED_SHADOW_PASS_PREFIX}render.cull 0`, SURFACE_COLOUR_PASS]
  assert.deepEqual(
    (await observed(TWO_PASSES, labels, 0, 0, {}, 4)).pagedShadow,
    [2],
    'the raster alone',
  )
  assert.deepEqual(
    (await observed(TWO_PASSES, [], 0, 0, {}, 4)).pagedShadow,
    [0],
    'a frame that ran none: the raster cost nothing',
  )
  // The raster's cull 1 → 3 ms, a pass of another stage 4 → 5, the pyramid's build 6 → 9: the whole
  // scope is 1 → 9 ms, the gap and the pass between them in it; the passes' own times add up to 5.
  const across = [
    `${PAGED_SHADOW_PASS_PREFIX}render.cull 0`,
    SURFACE_COLOUR_PASS,
    `${PAGED_SHADOW_PASS_PREFIX}occlusion.build`,
  ]
  const spread: [bigint, bigint][] = [
    [1n, 3n],
    [4n, 5n],
    [6n, 9n],
  ]
  assert.deepEqual((await observed(spread, across, 0, 0, {}, 4)).pagedShadow, [8])
})

test('the controller is handed the time of the shadow raster whether or not a budget is named: it keeps 0 for one that is not', async () => {
  const labels = [`${PAGED_SHADOW_PASS_PREFIX}render.cull 0`, SURFACE_COLOUR_PASS]
  assert.deepEqual((await observed(TWO_PASSES, labels)).pagedShadow, [2], 'a raster that ran')
  assert.deepEqual((await observed(TWO_PASSES, [])).pagedShadow, [0], 'none that ran')
})

test('each sample resolves the dynamic resolution’s settings of the session into the controller’s', async () => {
  const { rules } = await observed(TWO_PASSES, [], 0, 0, { dynamicResolutionHistorySize: 4 })
  assert.equal(rules.dynamicResolutionHistorySize, 4, 'the session’s')
  assert.equal(rules.dynamicResolutionHeadroomPercent, 10, 'the default for the rest')
})

test('the controller is handed whether the image was drawn as one of the frame pace’s paced frames, as its sample recorded it', async () => {
  // Read a few frames on, a cost of a loop on time at every refresh is never the pace's.
  const of = async (scalePaced: boolean) =>
    (await observed(TWO_PASSES, [], 0, 0, {}, 0, { scalePaced })).paced
  assert.deepEqual(await of(false), [false], 'drawn on time at every refresh')
  assert.deepEqual(await of(true), [true], 'drawn paced')
})
