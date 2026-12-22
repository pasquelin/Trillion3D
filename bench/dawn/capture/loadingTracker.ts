// When the bench's loading is over (`settleLoading`, `./frames.ts`): the engine's counters of what
// still arrives, read at each image drawn, quiet for so many images in a row with no page in flight,
// and no program compiling (`./programWait.ts`): an object joins the scene once its programs landed.
import {
  PROGRAM_QUIET_IMAGES,
  createProgramQuiet,
  programsText,
  type Programs,
} from './programWait.ts'

/** The engine counters that say the pages are still arriving: the geometry pages loaded and the texture tiles served, which only grow. */
const LOADING_COUNTERS = ['pageLoads', 'textureTilesServed'] as const
/** The pages in flight: while any is, the loading is not over, whatever the counters did. */
const IN_FLIGHT = 'pagesLoading'

/** One number of the metrics, or the named failure of a bench whose engine does not report it. */
function loadingMetric(metrics: Record<string, unknown> | null | undefined, key: string) {
  const value = metrics?.[key]
  if (typeof value !== 'number')
    throw new Error(
      `BENCH_LOADING: the engine's metrics carry no number ${key}, so the loading cannot be told over`,
    )
  return value
}

/**
 * Says when the loading is over: no page in flight and the counters of `LOADING_COUNTERS` not moved for `quiet` images in a row — the texture tiles left out once
 * `texturesIgnored` (their discovery by the feedback trickles on in a still view: a tile a few pixels read is found late, none is evicted). `push` takes the metrics of
 * each image drawn, reads `programs` — none in flight, and none landed for `PROGRAM_QUIET_IMAGES` images — and answers whether the loading is over; a metric the engine does not report fails the bench by name.
 */
export function createLoadingTracker(quiet: number, programs: Programs) {
  const programQuiet = createProgramQuiet(programs)
  let geometry = '',
    tiles = 0,
    flying = 0,
    still = 0,
    stillGeometry = 0
  return {
    push(metrics: Record<string, unknown> | null | undefined, texturesIgnored = false) {
      const [pages, served] = LOADING_COUNTERS.map((key) => loadingMetric(metrics, key))
      flying = loadingMetric(metrics, IN_FLIGHT)
      const now = `${LOADING_COUNTERS[0]} ${pages}`
      stillGeometry = now === geometry && !flying ? stillGeometry + 1 : 0
      still = stillGeometry && served === tiles ? still + 1 : 0
      geometry = now
      tiles = served
      const compiled = programQuiet.push() >= Math.min(quiet, PROGRAM_QUIET_IMAGES)
      return compiled && (texturesIgnored ? stillGeometry : still) >= quiet
    },
    /** The texture tiles served by the last image. */
    get tiles() {
      return tiles
    },
    /** The counters of the last image, named: what a loading that never ends was still doing. */
    get last() {
      return `${geometry}, ${LOADING_COUNTERS[1]} ${tiles}, ${IN_FLIGHT} ${flying}, programs compiling ${programsText(programs.flying())}`
    },
  }
}
