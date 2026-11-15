import { viewPublished } from '../../frame/backend/state/viewPublished.ts'
import { oncePerSharedDevice } from '../../gpu/core/deviceTenure.ts'
import { standInTexture } from '../../gpu/core/standIns.ts'

/**
 * THE BEER MAP OF THE CAMERA, as the translucent layers read it (`cameraReadWgsl.ts`): the image of the volumes composited with the
 * translucency makes, one image, a map of where the rays of the camera meet extinction and the radiance the volumes lay on them,
 * stacked in the two layers of one half-float 2D array (layer 0 the map, layer 1 the radiance image), at the volumes' own resolution.
 * Published by the frame that made it (`liveShadingFrame.ts`) for the image only, none where it made none; the blend pass binds
 * it or the one-texel stand-in that holds nothing (`cameraStandIn`), and the view says which (`BlendView.volumeCamera`).
 */
interface CameraMap {
  readonly view: GPUTextureView
  /** The camera's pixels a texel of the map covers, a side. */
  readonly factor: number
}

const published = viewPublished<CameraMap>()

/** The map the last image of `gpu` made, none where it made none. */
export const heterogeneousCameraOf = published.of

/** Gives the map of the image being drawn, or none (`undefined`). */
export const publishHeterogeneousCamera = published.publish

/** The one-texel two-layer array a pass that reads no map binds. */
export const cameraStandIn = oncePerSharedDevice((device: GPUDevice) =>
  standInTexture(device, 'Trillion3D heterogeneous volume camera map stand-in', 'rgba16float', {
    layers: 2,
  }).createView({ dimension: '2d-array' }),
)
