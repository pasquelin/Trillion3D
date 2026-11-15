// A play drawn in one view (`--view indirect-diffuse`, #1598): the main view's diagnostic mode set
// as its world is made (`world.diagnostic.mode`), so every frame it draws — its loading, its warm
// frames, the scenario's — is that view's, and each capture is read from the frame the play drew,
// nothing drawn between two of them. A capture never draws a frame of its own: one would advance the
// clocks and feed the temporal histories at a standing pose. Several views are several plays, each
// reaching the same instants on the deterministic mode; both sides of an A/B draw the same view.
// A view drawn on the page's own clock (`--view-clock real`) reaches no instant twice: what it
// shows is what a browser's frames show, a defect the deterministic mode never draws among them.

/** The clock a view's plays draw on (`--view-clock`): `fixed`, the deterministic mode — the world
 *  living one step a frame, every answer of the device landed before the next —, the default;
 *  `real`, the page's own — the bench's display timestamps, its loading's included, the device
 *  answering in its own time, as a browser's (#1598). */
export type ViewClock = 'fixed' | 'real'

/** The clock `--view-clock` names for a run drawn in `view`; refused by name without a view, in a
 *  ghost run (whose plays are held to each other on one step), or for a clock it is not. */
export function readViewClock(
  text: string | undefined,
  view: string | undefined,
  ghost: boolean,
): ViewClock {
  if (text === undefined) return 'fixed'
  if (!view) throw new Error('usage: --view-clock is the clock a --view run draws on')
  if (text !== 'fixed' && text !== 'real')
    throw new Error(`BENCH_VIEW: --view-clock ${text}: fixed or real`)
  if (text === 'real' && ghost)
    throw new Error('BENCH_VIEW: --view-clock real: a ghost run is held image by image on one step')
  return text
}

/** A play as its clock is asked: its ghost mode, its view, its view's clock, and the display
 *  intervals it lives a frame (`--step-ms`, `readStride`). */
type Clocked = { ghost: unknown; view: string | null; viewClock: string; stride: number }

/** Whether a play's world lives on the deterministic mode's fixed step (`BENCH_FIXED_STEP_MS`,
 *  `../runs/openPlay.ts`): a ghost run's; a view's, and a play's at several display intervals a
 *  frame, unless drawn on the page's clock — whose timestamps the step then spaces (`play.ts`). */
export function fixedStepAsked(play: Clocked) {
  if (play.ghost !== null) return true
  return play.viewClock !== 'real' && (play.view !== null || play.stride > 1)
}

/** Why a view cannot be drawn along `segments` on `clock`, `null` where it can: the deterministic
 *  mode lives one step a frame, which a parity path drawn at a rate of its own never takes; the
 *  page's clock takes the path's rate. */
export function viewPathRefusal(
  view: string | null,
  clock: ViewClock,
  segments: readonly { track?: unknown }[],
) {
  if (!view || clock === 'real' || !segments.some(({ track }) => track)) return null
  return 'BENCH_VIEW: --view plays on a fixed step; a parity path keeps its own rate (--view-clock real draws it on the page clock)'
}

/** The images of a view's play its per-image log reads from the world's first (`--view-log`,
 *  `viewLog.ts`), 0 none; refused by name without a view or for no whole number from 1. */
export function readViewLog(text: string | undefined, view: string | undefined) {
  if (text === undefined) return 0
  if (!view) throw new Error('usage: --view-log reads the images of a --view run')
  const images = Number(text)
  if (!Number.isInteger(images) || images < 1)
    throw new Error(`BENCH_VIEW: --view-log ${text}: a whole number of images from 1`)
  return images
}

/** The view a run's plays draw, from `--view`; `null` the image the page draws. */
export function readView(text: string | undefined) {
  if (text === undefined) return null
  if (!text || text.includes(','))
    throw new Error(
      `BENCH_VIEW: --view names one view (${JSON.stringify(text)}); several views are several runs, each drawing one from its first frame`,
    )
  return text
}

/** A world as a view is set on it: its diagnostic mode, which keeps what it had where the engine
 *  refuses the name. */
type Viewed = { diagnostic: { mode: string } }

/** Draws `world`'s frames in `view` from now on, refused by name where the engine has none
 *  (`BENCH_VIEW`). */
export function drawView(world: Viewed, view: string) {
  world.diagnostic.mode = view
  if (world.diagnostic.mode !== view)
    throw new Error(
      `BENCH_VIEW: the engine draws no view ${view} (the mode stays ${world.diagnostic.mode})`,
    )
}

/** Why `values` cannot take a view (`--view`), `null` where they can: a play that takes no capture
 *  — a timed A/B round, a dissect, a CPU profile, `--no-capture` — would play on the deterministic
 *  mode and read no view; an A/B takes one with its images alone (`--ab-images`). */
export function viewRefusal(values: Record<string, unknown>) {
  if (!values.view) return null
  const without = ['no-capture', 'cpu-profile', 'dissect'].filter((name) => values[name])
  if (values.ab && !values['ab-images']) without.push('ab')
  return without.length
    ? `BENCH_VIEW: --view is read from captures, which ${without.map((name) => `--${name}`).join(', ')} take none of`
    : null
}
