import { CUBE_FACES } from '../sky/read/engine.ts'
import { cubeFaceTargets, wholeCubeArray } from '../sky/skyLight/engine.ts'
import { CAPTURE_DISTANCE_FORMAT } from '../../lighting/cubeCapture/layout.ts'

/** The distances of the captures, mip 0 alone: one scratch cube the face copy writes beside the captured cube, copied into the capture's
 *  layer of the cube array the lighting reads once the capture is whole (`copyDistances`), as its colour is filtered into its layer. */
export function distanceTargets(device: GPUDevice, side: number, capacity: number) {
  const cube = (label: string, usage: number, layers: number) =>
    device.createTexture({
      label,
      size: { width: side, height: side, depthOrArrayLayers: CUBE_FACES * layers },
      format: CAPTURE_DISTANCE_FORMAT,
      usage,
    })
  const scratch = cube(
    'Trillion3D cube capture scratch distances',
    GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC | GPUTextureUsage.TEXTURE_BINDING,
    1,
  )
  const distances = cube(
    'Trillion3D cube capture distances',
    GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    capacity,
  )
  return {
    scratch,
    distances,
    faceTargets: cubeFaceTargets(scratch),
    view: wholeCubeArray(distances),
  }
}

/** What `distanceTargets` made. */
export type DistanceTargets = ReturnType<typeof distanceTargets>

/** A face copy's target `view`, cleared to zero. */
export const cleared = (view: GPUTextureView): GPURenderPassColorAttachment => ({
  view,
  loadOp: 'clear',
  clearValue: { r: 0, g: 0, b: 0, a: 0 },
  storeOp: 'store',
})

/** Encodes the copy of the scratch distances of side `side` into capture layer `layer` of the distances. */
export function copyDistances(
  encoder: GPUCommandEncoder,
  { scratch, distances }: DistanceTargets,
  side: number,
  layer: number,
) {
  encoder.copyTextureToTexture(
    { texture: scratch },
    { texture: distances, origin: { x: 0, y: 0, z: layer * CUBE_FACES } },
    { width: side, height: side, depthOrArrayLayers: CUBE_FACES },
  )
}
