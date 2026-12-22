// The programs a play waits for (#1710): the engine keeps an object out of its scene until the
// programs of its classes are compiled, and holds no frame meanwhile, so an image drawn while one
// compiles can miss the object. The bench reads the device's own answers
// (`../machine/deviceAnswers.ts`), so any commit's engine is watched the same way.

/** The programs (pipelines) asked aside: the labels of those the engine has not heard of yet, and
 *  how many it has heard of, refused ones included. */
export type Programs = { flying(): readonly string[]; landed(): number }

/** The images drawn after the last program landed before a view counts as whole: the object that
 *  waited for it joins, and may ask another program or a page, over a few images. */
export const PROGRAM_QUIET_IMAGES = 20

/** The labels a line names at most. */
const NAMED = 6

/** `labels` as a line says them: how many, then the first names. */
export const programsText = (labels: readonly string[]) =>
  labels.length
    ? `${labels.length} (${labels.slice(0, NAMED).join(', ')}${labels.length > NAMED ? ', …' : ''})`
    : '0'

/** Counts the images drawn since a program last flew or landed: `push` at each image, 0 while one
 *  flies. */
export function createProgramQuiet(programs: Programs) {
  let landed = programs.landed(),
    still = 0
  return {
    push() {
      const now = programs.landed()
      still = programs.flying().length || now !== landed ? 0 : still + 1
      landed = now
      return still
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
