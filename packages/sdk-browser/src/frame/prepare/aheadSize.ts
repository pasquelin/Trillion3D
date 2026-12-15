import { renderedSize, scaleOfImage, sizeDrawnIn, taaRuns } from '../backend/state/renderScale.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { asideTargets } from './targetsSet.ts'

/** The size and the display of the targets made aside, written in place by each image (`aheadImageSize`). */
const asideSize = [0, 0],
  asideDisplay = [0, 0]

/**
 * The size in the targets the main view's image about to be drawn takes, as its entry will set it (`drawFrameAt`), into
 * `size`: what a view drawn before it for it is sized by — a mirror's (`renderPlanarReflections`), the marked depth's
 * (`aheadTaaImage`) —, the image before's size not yet moved. At the controller's scale (`scaleOfImage`), in the targets
 * the image is drawn into: those the device granted aside, which the image's entry swaps in (`swapAsideTargets`: made
 * and granted), else those in place (`renderedSize`), one rule for both (`sizeDrawnIn`). A swap the entry still
 * refuses — the sorted translucency's buffers not ready, the device not answered — leaves those in place: the view
 * drawn before is then sized for the targets the image did not take, its resolution only, for that image.
 */
export function aheadImageSize(rt: WebgpuPagesRuntime, size: number[]) {
  const scale = scaleOfImage(rt, !taaRuns(rt)).scale
  const aside = asideTargets(rt)
  if (!aside?.set || !aside.granted) return void renderedSize(rt, scale, size)
  asideSize[0] = aside.renderWidth
  asideSize[1] = aside.renderHeight
  asideDisplay[0] = aside.width
  asideDisplay[1] = aside.height
  sizeDrawnIn(aside.apart, asideSize, aside.scale, asideDisplay, scale, size)
}
