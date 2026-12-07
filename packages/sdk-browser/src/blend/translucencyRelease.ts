import { releaseLateComposition } from './translucencyCompose.ts'
import { releaseTranslucencyDepth } from './translucencyDepth.ts'
import { releaseTranslucencyMarks } from './translucencyResponsive.ts'

/**
 * The translucency's passes a session made on `device`, its handle, given back at its close
 * (`disposeBlend`): the depth of the smaller layers, the marks laid back over the image and the
 * late composition each own a uniform the session writes; the next ask makes them again.
 */
export function releaseTranslucencyPasses(device: GPUDevice) {
  releaseTranslucencyDepth(device)
  releaseTranslucencyMarks(device)
  releaseLateComposition(device)
}
