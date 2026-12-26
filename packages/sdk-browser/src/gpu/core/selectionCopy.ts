import { sameElements, sameRange } from '../../../../math/src/matrix/matrixElements.ts'
import type { SelectionUniforms } from './selection.ts'

/** Whether two scalars differ, one that is absent counting as `fallback`. */
const differs = (a: number | undefined, b: number | undefined, fallback: number) =>
  (a ?? fallback) !== (b ?? fallback)

/** Same threshold, projection and pose: the view a readback describes. The render matrices, the
 *  planes that follow their jitter, the occlusion and the pyramid's image are not compared. Whether a
 *  cut stands for the next image asks them too (`stampMatches`, `../../geometry/dag/owner/cutOwner.ts`,
 *  which `cutStands` reads): a readback is the view's whatever its jitter. */
export function sameSelectionUniforms(a: SelectionUniforms, b: SelectionUniforms) {
  if (
    a.pixelError !== b.pixelError ||
    differs(a.cullOff, b.cullOff, 0) ||
    differs(a.clipFlags, b.clipFlags, 0) ||
    differs(a.viewDistanceScale, b.viewDistanceScale, 1) ||
    differs(a.primitiveDistanceScale, b.primitiveDistanceScale, 1) ||
    a.filter !== b.filter ||
    !sameRange(a.clipPlane, b.clipPlane, 4) ||
    a.near !== b.near ||
    differs(a.perspective, b.perspective, 1) ||
    a.pixelScale[0] !== b.pixelScale[0] ||
    a.pixelScale[1] !== b.pixelScale[1]
  )
    return false
  if (
    a.cameraWorld[0] !== b.cameraWorld[0] ||
    a.cameraWorld[1] !== b.cameraWorld[1] ||
    a.cameraWorld[2] !== b.cameraWorld[2]
  )
    return false
  return sameElements(a.view, b.view)
}

export function copySelectionUniforms(source: SelectionUniforms): SelectionUniforms {
  return {
    planes: source.planes.slice(),
    view: source.view.slice(),
    pixelScale: [source.pixelScale[0], source.pixelScale[1]],
    pixelError: source.pixelError,
    near: source.near,
    cameraWorld: [source.cameraWorld[0], source.cameraWorld[1], source.cameraWorld[2]],
    perspective: source.perspective,
    viewProj: source.viewProj.slice(),
    depthMap: [source.depthMap[0], source.depthMap[1]],
    viewSize: [source.viewSize[0], source.viewSize[1]],
    occlusion: source.occlusion,
    cullOff: source.cullOff,
    clipFlags: source.clipFlags,
    viewDistanceScale: source.viewDistanceScale,
    primitiveDistanceScale: source.primitiveDistanceScale,
    clipPlane: [...source.clipPlane],
    filter: source.filter,
    prevViewProj: source.prevViewProj?.slice(),
    prevDepthMap: source.prevDepthMap && [source.prevDepthMap[0], source.prevDepthMap[1]],
    prevSize: source.prevSize && [source.prevSize[0], source.prevSize[1]],
    bornFirst: source.bornFirst,
    frame: source.frame,
    raster: source.raster && {
      ...source.raster,
      buckets: source.raster.buckets && { ...source.raster.buckets },
    },
  }
}
