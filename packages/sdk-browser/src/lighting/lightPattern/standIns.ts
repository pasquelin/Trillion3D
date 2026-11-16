import { standInTexture } from '../../gpu/core/standIns.ts'
import { ATLAS_TEXTURE_FORMAT } from './layout.ts'

/**
 * What a program that reads the light patterns is bound to where the image has none: one texel of
 * atlas, which has no table (an atlas with no row for an entry answers no light pattern,
 * `lightPatternOf`). Made with the deferred placeholders.
 */
export function createLightPatternStandIns(device: GPUDevice) {
  const atlas = standInTexture(
    device,
    'Trillion3D empty light pattern atlas',
    ATLAS_TEXTURE_FORMAT,
    { storage: true },
  )
  return {
    read: atlas.createView(),
    destroy() {
      atlas.destroy()
    },
  }
}
