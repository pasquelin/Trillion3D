import { drawnZoom, perspectiveSlope } from '../../../math/src/projection/camera.ts'
import { resolveCameraWorld } from '../camera/world.ts'
import type { World } from '../session/world/world.ts'
import { drawnFromIn } from '../session/world/session.ts'
import { lodScale } from './lod.ts'
import { terrainFrame } from './frame.ts'
import { Terrain, stateOf, type TerrainOptions } from './terrain.ts'
import type { TerrainView } from './state.ts'

/**
 * THE TERRAIN FAMILY: the code of `terrain.create`, a chunk of its own that a page drawing no
 * terrain never downloads (`../session/host/families.ts`).
 */

/** The view a world draws, as a terrain chooses its levels by (`TerrainView`), rewritten in place. */
type HeldView = { eye: Float64Array; scale: number; perspective: boolean }

/** `view` written from `world`'s camera: its eye, and the scale of an error on its canvas at the
 *  world's `pixelError` (`lod.ts`). */
function readView(world: World, view: HeldView): TerrainView {
  // The eye through the camera contract, its rig resolved (`../camera/world.ts`).
  const camera = world.camera,
    e = resolveCameraWorld(camera).matrixWorld.elements
  view.eye[0] = e[12]
  view.eye[1] = e[13]
  view.eye[2] = e[14]
  const height = Math.max(world.canvas.height, 1)
  view.perspective = camera.projection === 'perspective'
  // The picture the camera draws, its overscan in it (`drawnZoom`).
  const zoom = drawnZoom(camera)
  const slope = view.perspective
    ? perspectiveSlope(camera.fov, zoom)
    : (camera.top - camera.bottom) / (2 * zoom)
  view.scale = lodScale(height, slope, world.pixelError)
  return view
}

/**
 * A terrain of `options` in `world`: added to its scene, its levels and its streaming followed at
 * each frame the world draws — before the frame, from its main view (`frame.ts`); a still view
 * costs one comparison. `terrain.dispose()` lets it go.
 */
export function createTerrain(world: World, options: TerrainOptions) {
  const terrain = new Terrain(options, (mesh) => drawnFromIn(world, mesh))
  const view: HeldView = { eye: new Float64Array(3), scale: 0, perspective: true }
  const stop = world.beforeFrame(() => {
    const state = stateOf(terrain)
    terrainFrame(state, readView(world, view), terrain.streamingSources)
    // A level waiting on its hand-over asks the frame that sees it handed over.
    if (state.pending) world.invalidate()
  })
  stateOf(terrain).detach = stop
  world.scene.add(terrain)
  world.invalidate()
  return terrain
}
