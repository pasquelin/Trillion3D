import { standInTexture } from '../../gpu/core/standIns.ts'
import { LAYER_MOTION_FORMAT, RESPONSIVE_FORMAT } from '../../blend/responsive.ts'
import { createNoTranslucency } from '../../blend/translucencyLayers.ts'
import { DISTORTION_FORMAT } from '../../scene/targetFormats.ts'

/** What a frame reads where its blends carry nothing: no responsiveness, from one texel of zero,
 *  no translucency, no light and a transmittance of 1, no layer's motion and no distortion — one
 *  texel each, which no pass reads while the uniform says none was drawn (`TaaView.layers`). */
export function createStandIns(device: GPUDevice) {
  const responsive = standInTexture(device, 'Trillion3D TAA no responsiveness', RESPONSIVE_FORMAT)
  const translucency = createNoTranslucency(device)
  const layerMotion = standInTexture(device, 'Trillion3D TAA no layer motion', LAYER_MOTION_FORMAT)
  const distortion = standInTexture(device, 'Trillion3D TAA no distortion', DISTORTION_FORMAT)
  return {
    responsive: responsive.createView(),
    translucency: translucency.createView(),
    layerMotion: layerMotion.createView(),
    distortion: distortion.createView(),
    destroy() {
      responsive.destroy()
      translucency.destroy()
      layerMotion.destroy()
      distortion.destroy()
    },
  }
}
