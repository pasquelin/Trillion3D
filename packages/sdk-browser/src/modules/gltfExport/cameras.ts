/**
 * A camera as glTF's: a perspective one by the vertical field it draws (`perspectiveSlope`: its
 * declared one, at least the engine's least, narrowed by its zoom and widened by its overscan), its near plane
 * and its picture's shape, and no far plane — the engine draws to infinity, which a glTF camera
 * without `zfar` says; an orthographic one by its box's half width and half height over its zoom (its overscan in it)
 * and its two planes. Both look down their node's `-z`, as the engine's do.
 */
import type { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { drawnZoom, perspectiveSlope } from '../../../../math/src/projection/camera.ts'
import { decomposeMatrix4 } from '../../../../math/src/matrix/matrix4Trs.ts'
import { resolveCameraWorld } from '../../camera/world.ts'
import type { GltfNode } from './document.ts'
import type { ExportContext } from './context.ts'

/** The rank of `camera`'s glTF camera. */
export function cameraOf(context: ExportContext, camera: Camera) {
  const { fov, near, far, aspect, left, right, top, bottom } = camera._optics
  // The frustum it draws: its zoom widened by its overscan.
  const zoom = drawnZoom(camera)
  const entry =
    camera.projection === 'perspective'
      ? {
          type: 'perspective',
          perspective: {
            yfov: 2 * Math.atan(perspectiveSlope(fov, zoom)),
            znear: near,
            aspectRatio: aspect,
          },
        }
      : {
          type: 'orthographic',
          orthographic: {
            xmag: (right - left) / (2 * zoom),
            ymag: (top - bottom) / (2 * zoom),
            znear: near,
            zfar: far,
          },
        }
  const named = { ...(camera.name && { name: camera.name }), ...entry }
  return context.writer.json.cameras!.push(named) - 1
}

/** A node of its own for `camera`, standing where it stands in the world (its pose resolved by the
 *  camera's contract, its rig's included): the view a page draws from (`world.camera`), which no
 *  scene holds. */
export function cameraNode(context: ExportContext, camera: Camera): GltfNode {
  const t = [0, 0, 0],
    r = [0, 0, 0, 1],
    s = [1, 1, 1]
  decomposeMatrix4(resolveCameraWorld(camera).matrixWorld.elements, t, r, s)
  return {
    name: camera.name || 'Camera',
    translation: t,
    rotation: r,
    camera: cameraOf(context, camera),
  }
}
