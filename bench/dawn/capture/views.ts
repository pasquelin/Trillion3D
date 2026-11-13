// A play drawn in one view (`--view indirect-diffuse`, #1598): the main view's diagnostic mode set
// as its world is made (`world.diagnostic.mode`), so every frame it draws — its loading, its warm
// frames, the scenario's — is that view's, and each capture is read from the frame the play drew,
// nothing drawn between two of them. A capture never draws a frame of its own: one would advance the
// clocks and feed the temporal histories at a standing pose. Several views are several plays, each
// reaching the same instants on the deterministic mode; both sides of an A/B draw the same view.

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
