/** Convergence turns at most: beyond that, what is missing is published, never waited for forever. */
const CONVERGE_LIMIT = 64

/** Images a convergence draws at most over the cycle's `phases`: the turns, then room for a whole
 *  quiet round (`texturesConverged`) after the last tile served — at a low render scale a round
 *  outnumbers the turns. */
export const convergeBound = (phases: number) => CONVERGE_LIMIT + 2 * phases

/** Images in a row that hear every pixel's missing picks: a convergence image asks them on every
 *  other row, the rows swapping each image (`feedbackMissing`, `../../../materials/virtual/requestWgsl.ts`). */
const ROWS_HEARD = 2

/**
 * True once a convergence may stop: a whole round of the cycle's `phases` jitter phases in a row
 * asked for nothing new — two images at least, so that every row asked (`ROWS_HEARD`), at a
 * barrier that takes no picture or without temporal accumulation —, and nothing is waited for that
 * will come.
 */
export const texturesConverged = (
  quiet: number,
  phases: number,
  pending: number,
  reading: boolean,
) => quiet >= Math.max(phases, ROWS_HEARD) && (!pending || !reading)

/** What a convergence that ended on a quiet round (`texturesConverged`) leaves of its view's pose:
 *  the view's images counted after its last image (`image`, `run.viewImages`: what the noise's clock anchors
 *  on, never `run.viewFrames`, which a frame drawn no image moves too), the tiles every seat had served by then
 *  (`served`, the residency's tally), the jitter phases its round heard, and the size its images
 *  were drawn at in the targets (`width`, `height`: `gpu.targetSize`). */
export type ConvergedPose = {
  image: number
  served: number
  phases: number
  width: number
  height: number
}

/**
 * THE SETTLED POSE: true when a barrier finds the textures of its view converged already (`was`,
 * the view's last convergence): the image after that convergence was the view's final image and
 * is the one it still holds — the noise's clock final at it (`noise`, `beginNoiseImage`), which an
 * image the hold drew since for a reason of its own voids —, no seat served a tile since
 * (`served`), and the barrier asks no jitter phase the convergence did not hear (`phases`). Every
 * pixel of that pose was heard: a barrier that drew its round again would hear nothing new. A pose
 * that moved since — a revision, a term, a tile landed by this seat — drew an image for it, which
 * voided the final image, and its own final image is a later one; a tile another seat landed moves
 * no revision of this view, and is counted. Such a pose, and one a view came to hold with no
 * convergence — its ordinary images hear one pixel in 256 —, is converged.
 */
export const convergedBefore = (
  was: ConvergedPose | undefined,
  noise: { final: boolean; anchor: number },
  served: number,
  phases: number,
) =>
  !!was &&
  noise.final &&
  noise.anchor === was.image &&
  served === was.served &&
  phases <= was.phases

/** Whether an image of the view drawn now at `size` in the targets (`gpu.targetSize`) is drawn at
 *  the size its pose's convergence drew at (`was`): a render scale the dynamic resolution moved
 *  under a measurement's forced draws moves no revision, and reads other levels of each texture. */
export const drawnAtSize = (was: ConvergedPose, size: readonly number[]) =>
  size[0] === was.width && size[1] === was.height

/** True while the drain draws one more image: a page made or unmade resident after the last image
 *  (`seen`, `now`: the pool's residency revision), which no shadow map saw yet — the pages it
 *  stales are drawn again within the barrier; or shadows unsettled. */
export const drainsAgain = (seen: unknown, now: unknown, unsettled: () => boolean) =>
  seen !== now || unsettled()

/**
 * The passes after the last tile served or left pending whose speaking pixels name what is missing and that the view waits through (`counters.verifying`): one pixel in 256 speaks on an ordinary image and
 * a request wavers with the jitter, so a view that stopped asking after a few images may only have been unheard. The rule of the barrier (`texturesConverged`) holds on the live loop: a
 * whole round of the cycle's `phases`, two images at least for the rows, and one more for the feedback that comes back an image later; the same in every world whatever its phase.
 */
export const verifyImages = (phases: number) => Math.max(phases, ROWS_HEARD) + 1

/**
 * THE STILL VIEW'S HEARING: on a view whose camera stands (`still`, the view's revision: a scene that streams in moves it not), the `ROWS_HEARD` images after a pass that landed tiles
 * (`sinceLanded`, the heard passes since one served a tile), hear every pixel, every other row naming its first missing pick, as a barrier's images do.
 * Tiles still on their way do not stop it (#1677): a tile in flight named again starts no second read, and waiting for the slowest of a round
 * before hearing the next made the discovery serial — one pixel in 256 spoke meanwhile, and long-district trickled its textures for 40 s, ten a
 * second, never seven in flight. Nor do they hold it on: each landing hears every pixel again, but a tile that stays on its way — a slow network, a
 * lost read — lands nothing, and the images after hear their speaking pixels alone until the next landing, never every pixel of every image. A
 * pool that refuses lands nothing, and nothing is heard again for it until it grows (`sinceGrown`, the images since the pool last changed): the
 * budget changed, and what it refused is asked again — the pool moves its budget only when the room changes and keeps the mips it budgeted until then.
 */
export const hearsEveryPixel = (
  still: boolean,
  { sinceLanded }: { sinceLanded: number },
  sinceGrown = Infinity,
) => still && Math.min(sinceLanded, sinceGrown) < ROWS_HEARD
