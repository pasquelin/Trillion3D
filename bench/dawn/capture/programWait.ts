// What a play waits for beside its pages and tiles (#1710): the engine keeps an object out of its
// scene until the programs of its classes are compiled, and holds no frame meanwhile, so an image
// drawn while one compiles, or while an object still joins, can miss the object. The programs are
// read in the device's own answers (`../machine/deviceAnswers.ts`), the same way for any commit's
// engine; the joins are the played engine's word, where it has one (`./worldSettles.ts`).

/** The programs (pipelines) asked aside: the labels of those the engine has not heard of yet, and
 *  how many it has heard of, refused ones included. */
export type Programs = { flying(): readonly string[]; landed(): number }

/** Settles once the world reflects every change made so far, its joins through: called beside the
 *  frames, never awaited in their place. */
export type Settles = () => Promise<unknown>

/** The images drawn since a program last flew or landed, or an object last joined, before a view
 *  counts as whole: what landed is drawn, and an engine that says nothing of its joins may ask
 *  another program or a page over a few images. */
export const SCENE_QUIET_IMAGES = 20

/** The labels a line names at most. */
const NAMED = 6

/** `labels` as a line says them: how many, then the first names. */
export const programsText = (labels: readonly string[]) =>
  labels.length
    ? `${labels.length} (${labels.slice(0, NAMED).join(', ')}${labels.length > NAMED ? ', …' : ''})`
    : '0'

/** Asks `settles` again each time it answered: `joining` says, at each image, whether the last ask
 *  is still out. One that failed counts as out, and is asked again. */
function watchJoins(settles: Settles) {
  let out = false,
    failed: string | null = null
  const ask = () => {
    out = true
    failed = null
    settles().then(
      () => (out = false),
      (error: unknown) => {
        out = false
        failed = String(error)
      },
    )
  }
  ask()
  return {
    joining() {
      const joining = out || failed !== null
      if (!out) ask()
      return joining
    },
  }
}

/** Counts the images drawn since the scene last changed: `push` at each image, 0 while a program
 *  flies or an object joins. `quiet` once `images` of them are counted. */
export function createSceneQuiet(
  programs: Programs,
  settles?: Settles,
  images = SCENE_QUIET_IMAGES,
) {
  const joins = settles ? watchJoins(settles) : null
  let landed = programs.landed(),
    still = 0,
    joining = false,
    busy = false
  return {
    push() {
      const now = programs.landed()
      joining = joins?.joining() ?? false
      busy = programs.flying().length > 0 || now !== landed || joining
      landed = now
      still = busy ? 0 : still + 1
    },
    get quiet() {
      return still >= images
    },
    /** Whether the last image was drawn as a program flew or landed, or an object joined. */
    get busy() {
      return busy
    },
    /** What the last image waited for. */
    get text() {
      return `programs compiling ${programsText(programs.flying())}${joining ? ', objects still joining' : ''}`
    },
  }
}

/** A wait's limit, counted from the last program that landed, never from the start: a busy machine
 *  compiles a world's programs slowly, one after another. The call throws once past it — by the
 *  names of the programs that never landed, else what `waited` says. */
export function createWaitLimit(
  programs: Programs,
  limitMs: number,
  waited: (seconds: string) => string,
) {
  let landed = programs.landed(),
    since = performance.now()
  return () => {
    const now = programs.landed()
    if (now !== landed) {
      landed = now
      since = performance.now()
    }
    if (performance.now() - since <= limitMs) return
    const seconds = `${limitMs / 1000} s`
    const flying = programs.flying()
    throw new Error(
      flying.length
        ? `BENCH_PROGRAMS: programs still compiling, none landed for ${seconds}: ${programsText(flying)}`
        : waited(seconds),
    )
  }
}
