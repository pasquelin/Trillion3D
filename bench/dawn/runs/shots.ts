// The frames a ghost run captures along a segment (#1598), declared with its path as a plan: windows
// of ten frames in a row at chosen instants — the frame before a disocclusion, its frame and the
// eight after it — and one frame every so many. A run overrides both (`--ghost-windows`,
// `--ghost-every`); a still view (`stand`) captures each of its frames.
//
// What a path's reference costs: S references (the plan's frames, those of its still views left
// out), each the view held then 64 samples, after the P frames the path plays at render scale 1:
//   T ≈ load + P · t₁ + S · ((H + 64) · t₁ + r)
// t₁ the time of one frame at the play's quality, render scale 1 and the run's display, H the frames
// the view takes to hold after a step of the world (each record says it: `framesToHold`), r the
// read back and the PNG and depth written (about a second at 3 131 × 2 107). With t₁ = 0.1 s, H = 60
// and r = 1 s a reference takes about 13.4 s: 15 minutes hold some 55 references beside a path of
// 1 500 frames (2.5 min of its own), 45 beside one of 2 700 (4.5 min).
import { ceilDiv } from '../../../packages/math/src/scalar/integers.ts'

/** The frames a ghost run captures along a segment: `windows`, each the start `k` of a
 *  disocclusion window, frames `k - 1` to `k + 8`; `every`, one frame every so many from the first. */
export type ShotPlan = { windows?: readonly number[]; every?: number }

/** The frames of a window starting at `k` that come before it: the one whose surfaces it uncovers. */
const WINDOW_BEFORE = 1
/** The frames of a window from its start: the start and the eight after it. */
const WINDOW_FRAMES = 9

/** The frames of the window starting at `k`: `k - 1` to `k + 8`. */
export const windowFrames = (k: number) =>
  Array.from({ length: WINDOW_BEFORE + WINDOW_FRAMES }, (_, i) => k - WINDOW_BEFORE + i)

function fail(message: string): never {
  throw new Error(`BENCH_GHOST_SHOTS: ${message}`)
}

/** Refuses by name a plan a segment of `frames` frames cannot play: a window whose frames fall
 *  outside it, a step that is no whole number from 1, a plan that captures nothing. */
export function checkPlan(name: string, { windows = [], every }: ShotPlan, frames: number) {
  for (const k of windows)
    if (!Number.isInteger(k) || k - WINDOW_BEFORE < 0 || k + WINDOW_FRAMES > frames)
      fail(`${name}: the window at ${k} needs frames ${k - 1} to ${k + 8} of its ${frames}`)
  if (every !== undefined && (!Number.isInteger(every) || every < 1))
    fail(`${name}: one frame every ${every}, not a whole number from 1`)
  if (!windows.length && every === undefined) fail(`${name}: a plan of no window and no step`)
}

/** The frames `plan` captures along a segment of `frames` frames, in order, each once. */
export function plannedShots({ windows = [], every }: ShotPlan, frames: number) {
  const shots = new Set(windows.flatMap(windowFrames))
  if (every) for (let frame = 0; frame < frames; frame += every) shots.add(frame)
  return [...shots].filter((frame) => frame >= 0 && frame < frames).sort((a, b) => a - b)
}

/** The frames a segment captures, in order, each once: its path's shots (`track`), else in a ghost
 *  run (`planned`) those of its plan; `null` where it captures its last frame alone. */
export function shotFrames(
  segment: { frames: number; shots?: ShotPlan; track?: { shots: readonly number[] } },
  planned: boolean,
): readonly number[] | null {
  if (segment.track) return [...new Set(segment.track.shots)]
  return planned && segment.shots ? plannedShots(segment.shots, segment.frames) : null
}

/** The frames of `shots` a play drawing every `stride`-th frame draws, the same instants (#1598);
 *  refused by name where a plan keeps none of them (`BENCH_GHOST_STEP`). */
export function strided(shots: readonly number[] | null, stride: number) {
  if (!shots || stride === 1) return shots
  const kept = shots.filter((frame) => frame % stride === 0)
  if (shots.length && !kept.length)
    throw new Error(
      `BENCH_GHOST_STEP: none of the frames ${shots.join(', ')} falls on every ${stride}th frame`,
    )
  return kept
}

/** The images a play drawing every `stride`-th frame draws of a segment of `frames` display
 *  frames: the scenario counts the display's, so a segment of 3 frames at 3 is one image. */
export const imagesPlayed = (frames: number, stride: number) => ceilDiv(frames, stride)

/** The frames whose reference depth a window's mask is built from: each window's `k - 1` and `k`. */
export const depthShots = ({ windows = [] }: ShotPlan) =>
  new Set(windows.flatMap((k) => [k - WINDOW_BEFORE, k]))

/** A segment as its shots are read from it. */
type Planned = { name: string; frames: number; stand?: boolean; shots?: ShotPlan }

/** What a run gives over the plans it plays: windows, a step; either left out keeps the plan's. */
type PlanOverride = { windows?: readonly number[]; every?: number }

/**
 * `segments` with `override` over the plan of each one that moves (a still view keeps its own: it
 * captures each of its frames), each plan checked against its segment (`checkPlan`). Refused by
 * name: an override of a scenario that declares no plan.
 */
export function withPlans<S extends Planned>(segments: readonly S[], override: PlanOverride) {
  const overridden = override.windows !== undefined || override.every !== undefined
  if (overridden && !segments.some((segment) => segment.shots && !segment.stand))
    fail('the scenario declares no shots to override: a ghost path declares them')
  return segments.map((segment) => {
    if (!segment.shots) return segment
    const { windows, every } = segment.shots
    const shots = segment.stand
      ? segment.shots
      : { windows: override.windows ?? windows, every: override.every ?? every }
    checkPlan(segment.name, shots, segment.frames)
    return { ...segment, shots }
  })
}

/** A run's `--ghost-windows 120,900`: the starts of its windows, whole numbers. */
export function readWindows(text: string | undefined) {
  if (text === undefined) return undefined
  const windows = text.split(',').map(Number)
  if (!text || !windows.every(Number.isInteger))
    fail(`--ghost-windows ${text}: the windows' first frames, whole numbers split by commas`)
  return windows
}

/** A run's `--ghost-every 90`: one frame every so many. */
export function readEvery(text: string | undefined) {
  if (text === undefined) return undefined
  const every = Number(text)
  if (!Number.isInteger(every) || every < 1)
    fail(`--ghost-every ${text}: one frame every so many, a whole number from 1`)
  return every
}
