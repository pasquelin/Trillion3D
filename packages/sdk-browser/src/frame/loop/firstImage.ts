import { cpuNow } from '../../diagnostic/time/stopwatch.ts'
import { FALLBACK_REFRESH_MS } from '../scale/scaleTargets.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { viewLoading } from './unsettled.ts'
import { endFirstImageWaits, firstImageWaits } from './firstImageWaits.ts'
import { noteFirstImage, programsAsked } from '../../lighting/deferred/compileLedger.ts'
import { contextReader } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { LOADING_RULES } from '../../../../sdk-core/src/contracts/loadingOptions.ts'

const readLoading = contextReader(LOADING_RULES)

/**
 * THE SESSION'S FIRST IMAGE, SHOWN ONLY ONCE THE VIEW HAS LOADED: the initial load. A world is
 * never presented before the streaming of the cells ahead of its viewer has completed: until the
 * main view has loaded once — every cell wished ahead within the veil's reach visible, its content
 * placed and its roots resident, every one ahead past it visible or under a stand-in drawn
 * (`WorldCells.shown`, `veilHolds`), none beside or behind waited for, the root cover in, the cut
 * read back, the view still and what the scene held joined (`viewLoading`) — each image is drawn
 * whole, its cut read back, its pages and tiles asked, but none is presented
 * (`WebgpuRunState.imageWithheld`): the canvas keeps what it showed — the page behind it, or the
 * image of a session closed on it (`../../gpu/core/canvasHandover.ts`).
 * The fields of the meshes made at run time are waited for by no image: asked as the preparation
 * started, they build at the load's pace till those asked before the first image end, its traces
 * meeting each mesh as its field lands (`../../lighting/distanceField/runtime/sessionFields.ts`).
 * Loaded, the view waits once more for what was on its way then to draw it whole — the list of
 * visible clusters its roots ask, the code of the passes it shows, thin water's among them, and their
 * programs —, each once and five seconds at most in all (`firstImageWaits.ts`), then is shown as it is.
 * Every view's images are withheld with the main view's. During it the partition holds no cell
 * back from loading and weighs no slow streaming (`Engine.initialLoad`), and no HLOD switch waits
 * on a warm-up; it ends with the first image (`WorldCells.firstImageShown`).
 *
 * Meanwhile loading takes the whole main-thread frame (`FALLBACK_REFRESH_MS`, the frame of the
 * slowest display drawn for), not the share an image on screen leaves it (`FrameClock.widen`):
 * cells, arrivals, rows, tiles and the residency queue spend it, so the near cells arrive as fast
 * as the network and the device allow. The device stays bounded by the loop's own admission: no
 * image is drawn past the frames in flight (`skipsWebgpuFrame`).
 *
 * With `loadingVeil` off (`world.loading`), no image is withheld, and none of those last waits is made: each is shown as it is drawn,
 * the world filling in on screen, at the display's pace; the load keeps its other ways, and the
 * opening is said once the view has loaded, as with the veil.
 *
 * The first image is the first drawn once the view has loaded; from then on every image is
 * presented, but while a partition's load blocks on slow streaming (`Engine.streamingBlocks`,
 * `../../geometry/partition/slowStreaming.ts`): the gate closes again till the cells it waits for
 * show, the loop given the whole frame meanwhile. Any other move that outruns streaming is drawn by
 * what is resident, as any image. The opening is said once (`first-image`): the frame, and the
 * time since the page's navigation began — the page's time to its first image.
 *
 * Read at each image's entry, before its hold (`../render/render.ts`): what the last image left —
 * its cut adopted, its rows sent, the cells it switched — is what this one is drawn with.
 */
export function followFirstImage(rt: WebgpuPagesRuntime) {
  const { run, views, capture, clock, diag } = rt
  if (views.active !== views.main || capture.capturing) return
  const veiled = readLoading(rt, 'loadingVeil')
  if (!run.initialLoad) return followBlockingLoad(rt, veiled)
  // Unveiled, the image on screen waits for no more than the view's load: the programs asked after it
  // hold no frame.
  if (viewLoading(rt) || (veiled && firstImageWaits(rt))) {
    // Unveiled (`loadingVeil` off), each image is shown as it is drawn, at the display's pace.
    run.imageWithheld = veiled
    if (veiled) clock.widen(FALLBACK_REFRESH_MS)
    else clock.narrow()
    return
  }
  run.imageWithheld = run.initialLoad = false
  endFirstImageWaits(rt)
  // A program asked from now on is late: a frame may be held on it after the first image. One a
  // caller swaps in is started from now on, never held (`askedWhileLoading`).
  run.programsAskedBefore = programsAsked(rt.gpu.device)
  if (rt.gpu.device) noteFirstImage(rt.gpu.device)
  run.gpuSelection?.world?.firstImageShown()
  clock.narrow()
  diag.engineDiagnostic('first-image', 'The view has loaded: its first image is shown', {
    frame: run.frame,
    sinceNavigationMs: cpuNow(),
  })
}

/** Once the first image is shown: the images withheld while a partition's load blocks on slow
 *  streaming, the loop's frame wide meanwhile, and presented again once it blocks no more; never
 *  withheld while the world is `veiled` no more (`loadingVeil` off). */
function followBlockingLoad({ run, clock }: WebgpuPagesRuntime, veiled: boolean) {
  const withheld = veiled && run.streamingBlocks
  if (run.imageWithheld === withheld) return
  run.imageWithheld = withheld
  if (run.imageWithheld) clock.widen(FALLBACK_REFRESH_MS)
  else clock.narrow()
}
