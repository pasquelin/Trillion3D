// When the bench's loading is over (`settleLoading`, `./frames.ts`): the engine's counters of what
// still arrives, read at each image drawn, quiet for so many images in a row with no page in flight,
// and the scene whole (`./programWait.ts`): no program compiling, no object joining.
import type { createSceneQuiet } from './programWait.ts'

/** The engine counters that say the pages are still arriving: the geometry pages loaded and the
 *  texture tiles served, which only grow. */
const LOADING_COUNTERS = ['pageLoads', 'textureTilesServed'] as const
/** The pages in flight: while any is, the loading is not over, whatever the counters did. */
const IN_FLIGHT = 'pagesLoading'

/** After so long the texture tiles still arriving no longer hold the loading: the geometry alone
 *  does. A deterministic play counts it in images — about those 30 s draw at the bench's display —,
 *  so its loading ends at the same image whatever the machine's speed (#1598). */
export const LOADING_TEXTURES_MS = 30_000
export const LOADING_TEXTURES_IMAGES = 720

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
 * Says when the loading is over: no page in flight, the counters of `LOADING_COUNTERS` not moved
 * for `quiet` images in a row, and `scene` quiet — the texture tiles left out once
 * `texturesIgnored` (their discovery by the feedback trickles on in a still view: a tile a few
 * pixels read is found late, none is evicted). `push` takes the metrics of each image drawn and
 * answers whether the loading is over; a metric the engine does not report fails the bench by name.
 */
export function createLoadingTracker(quiet: number, scene: ReturnType<typeof createSceneQuiet>) {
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
      scene.push()
      return scene.quiet && (texturesIgnored ? stillGeometry : still) >= quiet
    },
    /** The texture tiles served by the last image. */
    get tiles() {
      return tiles
    },
    /** The counters of the last image, named: what a loading that never ends was still doing. */
    get last() {
      return `${geometry}, ${LOADING_COUNTERS[1]} ${tiles}, ${IN_FLIGHT} ${flying}, ${scene.text}`
    },
  }
}

/**
 * How long the texture tiles hold the loading, counted from the last image that found the scene
 * changing (`busy`): an object that joins late is given as long for its tiles as the first.
 * `inImages`: a deterministic play's, counted in images. `ignored`, asked before each image, says
 * whether they no longer hold it; `said`, the line of a loading that ended so.
 */
export function createTextureGrace(
  tracker: { readonly tiles: number },
  scene: { readonly busy: boolean },
  inImages: boolean,
) {
  let images = 0,
    since = performance.now(),
    ignoring: { tiles: number; images: number } | null = null
  return {
    ignored() {
      if (scene.busy) {
        images = 0
        since = performance.now()
        ignoring = null
      }
      const over = inImages
        ? images >= LOADING_TEXTURES_IMAGES
        : performance.now() - since > LOADING_TEXTURES_MS
      if (over) ignoring ??= { tiles: tracker.tiles, images }
      images++
      return over
    },
    said() {
      return ignoring
        ? `loading over on the geometry; texture tiles still arriving: ${tracker.tiles - ignoring.tiles} in ${images - ignoring.images} images`
        : null
    },
  }
}
