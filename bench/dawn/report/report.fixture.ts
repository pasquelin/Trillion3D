// The records the report's tests read: seeded times, a measured pass, a drawn frame.
import { lcgRandom } from '../../../packages/math/src/sequence/random.ts'
import { COUNTS, type Counts } from '../capture/captureGpu.ts'
import type { FrameRecord } from '../capture/frames.ts'
import type { NotWhole } from '../capture/frameGpu.ts'
import type { BenchPass } from '../passes/benchPasses.ts'
import { emptyWork } from '../passes/passWorkHooks.ts'

/** `n` times about `base`, a seeded noise of `amp` wide, the same on every run. */
export const seededTimes = (base: number, n: number, seed: number, amp = 0.2) => {
  const next = lcgRandom(seed)
  return Array.from({ length: n }, () => base + (next() - 0.5) * amp)
}

/** A compute pass `name` of `median` ms, a tenth of the frame, a thousand groups of 256: `extra` over it, `extra.work` over its work. */
export const benchPass = (
  name: string,
  median: number,
  { work, ...extra }: Partial<BenchPass> & { work?: object } = {},
) =>
  ({
    name,
    stage: 'other',
    kind: 'compute',
    median,
    mean: median,
    waitMs: 0,
    share: 0.1,
    encoded: { ...emptyWork(), calls: 1, groups: 1000, invocations: 256_000, ...work },
    ...extra,
  }) as BenchPass

/** The timed compute pass `label`, the `k`-th of its frame (its stamps the `2k`-th and the next), of `calls` calls. */
export const stampedPass = (label: string, k: number, calls = 1) => ({
  label,
  kind: 'compute' as const,
  at: 2 * k,
  ...emptyWork(),
  calls,
})

/** The counts of a frame that submitted `submits` times, and did nothing else. */
export const countsOf = (submits: number) =>
  ({ ...Object.fromEntries(COUNTS.map((key) => [key, 0])), submits }) as Counts

/** A drawn frame of the one pass `pass`, `gpuMs` long, its union its GPU time unless `notWhole` says why not: `more` over it. */
export const drawnFrame = (
  gpuMs: number,
  pass: { label: string; kind: 'render' | 'compute' },
  more: Partial<FrameRecord> = {},
  notWhole: NotWhole | null = null,
): FrameRecord => ({
  drawn: true,
  frame: null,
  gpu: {
    passes: [
      {
        ...pass,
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
    notWhole,
  },
  cpuMs: 1,
  wallMs: gpuMs,
  loopMs: 1,
  counts: countsOf(0),
  engineCpuMs: null,
  engineGpuMs: null,
  sample: null,
  counters: {},
  heldOn: null,
  programs: [],
  ...more,
})
