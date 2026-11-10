import { drawnZoom, perspectiveSlope } from '../../../math/src/projection/camera.ts'
import type { Camera } from '../../../sdk-core/src/world/camera/camera.ts'
import { resolveCameraWorld } from '../camera/world.ts'
import type { World } from '../session/world/world.ts'
import { drawnFromIn, mainRectIn, viewSightsIn } from '../session/world/session.ts'
import { canvasPixels } from '../session/world/viewRect.ts'
import type { ViewRect } from '../session/world/views.ts'
import { lodScale } from './lod.ts'
import { terrainFrame } from './frame.ts'
import { Terrain, stateOf, type TerrainOptions } from './terrain.ts'
import type { TerrainView } from './state.ts'

/**
 * THE TERRAIN FAMILY: the code of `terrain.create`, a chunk of its own that a page drawing no
 * terrain never downloads (`../session/host/families.ts`).
 */

/** A view a world draws, as a terrain chooses its levels by (`TerrainView`), rewritten in place. */
type HeldView = { eye: Float64Array; scale: number; perspective: boolean }

const drawn: ViewRect = { x: 0, y: 0, width: 0, height: 0 }

/** `view` written from `camera`, drawn over `rect` of `canvas` (the whole of it for none): its eye,
 *  and the scale of an error on its picture at the world's `pixelError` (`lod.ts`), at the zoom the
 *  engine draws it with — its overscan widening it (`drawnZoom`). */
function readView(
  world: World,
  camera: Camera,
  canvas: HTMLCanvasElement,
  rect: ViewRect | undefined,
  view: HeldView,
) {
  // The eye through the camera contract, its rig resolved (`../camera/world.ts`).
  const e = resolveCameraWorld(camera).matrixWorld.elements
  view.eye[0] = e[12]
  view.eye[1] = e[13]
  view.eye[2] = e[14]
  const height = Math.max(canvasPixels(canvas, rect, drawn).height, 1),
    zoom = drawnZoom(camera)
  view.perspective = camera.projection === 'perspective'
  const slope = view.perspective
    ? perspectiveSlope(camera.fov, zoom)
    : (camera.top - camera.bottom) / (2 * zoom)
  view.scale = lodScale(height, slope, world.pixelError)
}

/** `views` written from every view `world` draws — its main one, then each beside it
 *  (`world.addView`) —, one held view more made only when a view is added. */
function readViews(world: World, views: HeldView[]): readonly TerrainView[] {
  const sights = viewSightsIn(world)
  while (views.length < 1 + sights.length)
    views.push({ eye: new Float64Array(3), scale: 0, perspective: true })
  views.length = 1 + sights.length
  readView(world, world.camera, world.canvas, mainRectIn(world), views[0])
  for (let s = 0; s < sights.length; s++)
    readView(world, sights[s].camera, sights[s].canvas, sights[s].viewport, views[s + 1])
  return views
}

/**
 * A terrain of `options` in `world`: added to its scene, its levels and its streaming followed at
 * each frame the world draws — before the frame, from every view it draws (`frame.ts`); still
 * views and sources cost a comparison each. `terrain.dispose()` lets it go.
 */
export function createTerrain(world: World, options: TerrainOptions) {
  const terrain = new Terrain(options, (mesh) => drawnFromIn(world, mesh))
  const views: HeldView[] = []
  const stop = world.beforeFrame(() => {
    const state = stateOf(terrain)
    terrainFrame(state, readViews(world, views), terrain.streamingSources)
    // A level waiting on its hand-over asks the frame that sees it handed over.
    if (state.pending) world.invalidate()
  })
  stateOf(terrain).detach = stop
  world.scene.add(terrain)
  world.invalidate()
  return terrain
}
