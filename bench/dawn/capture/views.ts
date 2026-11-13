// A capture in several views (`--views beauty,no-temporal-aa,indirect-diffuse,lighting`, #1598):
// at a captured frame the bench's clock stands, and the main view is drawn again in each view asked
// (`world.diagnostic.mode`) — the frames that draw none, held on an answer, drawn again — and read,
// then the view the play drew is given back. The view the play draws is the frame's own capture.
// Both sides of an A/B take the same views at the same frames: the frames after them are alike.
import { runFrames, type BenchClock, type FrameRig } from './frames.ts'

/** The frames a view gets to draw an image of its own. */
const VIEW_FRAMES = 16

/** The diagnostic views a run asks, from `--views`. */
export const readViews = (text: string | undefined) => (text ?? '').split(',').filter(Boolean)

/**
 * The main view at this instant in each of `views` but the one the play draws, each read by `read`
 * into `<stem>-<view>.png`: the clock standing, the view's mode set, frames drawn until one draws an
 * image, held on no answer. A view the engine has not is refused by name (`BENCH_VIEW`). Resolves to
 * the files read.
 */
export async function takeViews(
  rig: FrameRig,
  clock: BenchClock,
  views: readonly string[],
  stem: string,
  read: (file: string) => Promise<unknown>,
) {
  const { diagnostic } = rig.world
  const drawn = diagnostic.mode
  const standing = clock.frozen
  const files: string[] = []
  clock.frozen = true
  try {
    for (const view of views) {
      if (view === drawn) continue
      diagnostic.mode = view
      if (diagnostic.mode !== view)
        throw new Error(
          `BENCH_VIEW: the engine draws no view ${view} (the mode stays ${diagnostic.mode})`,
        )
      for (let frame = 1; ; frame++) {
        const [record] = await runFrames(rig, clock, 1)
        if (record.drawn && record.heldOn === null) break
        if (frame >= VIEW_FRAMES)
          throw new Error(`BENCH_VIEW: the view ${view} drew no image in ${VIEW_FRAMES} frames`)
      }
      const file = `${stem}-${view}.png`
      await read(file)
      files.push(file)
    }
  } finally {
    diagnostic.mode = drawn
    clock.frozen = standing
  }
  return files
}
