import { renderExtent } from '../scale/renderScaleOption.ts'
import { renderedSize, scaleOfImage, taaRuns } from '../backend/state/renderScale.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

/**
 * The size in the targets the main view's image about to be drawn takes, as its entry will set it (`drawFrameAt`), into
 * `size`: what a view drawn before it for it is sized by — a mirror's (`renderPlanarReflections`), the marked depth's
 * (`aheadTaaImage`) —, the image before's size not yet moved. At the controller's scale (`scaleOfImage`), in the targets
 * the image is drawn into: those the device granted aside, which the image's entry swaps in (`swapAsideTargets`), else
 * those in place (`renderedSize`). A swap the entry still refuses — the sorted translucency's buffers not ready, the
 * device not answered — leaves those in place: the view drawn before is then sized for the targets the image did not
 * take, its resolution only, for that image.
 */
export function aheadImageSize(rt: WebgpuPagesRuntime, size: number[]) {
  const scale = scaleOfImage(rt, !(rt.gpu.temporal && taaRuns(rt))).scale
  // The targets made aside, read here as `asideTargets` reads them: importing it would close a ring of modules
  // through the temporal pass (`../../post/taa/frame.ts`).
  const aside = rt.gpu.targetGrant
  if (aside?.mode !== 'aside' || !aside.set || !aside.settled || !aside.granted)
    return void renderedSize(rt, scale, size)
  if (!aside.apart) {
    size[0] = aside.renderWidth
    size[1] = aside.renderHeight
    return
  }
  const drawn = Math.min(scale, aside.scale)
  size[0] = renderExtent(aside.width, drawn)
  size[1] = renderExtent(aside.height, drawn)
}
