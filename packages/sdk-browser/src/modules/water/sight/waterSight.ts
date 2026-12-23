import { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import type { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import { isWaterGraph } from '../../../../../sdk-core/src/world/material/graph/outputs.ts'
import { shadowsRun } from '../../shadows/world/engine.ts'
import { CAUSTIC_LEAST_FALL } from '../world/causticSun.ts'
import type { InstancedMesh } from '../../../../../sdk-core/src/world/object/instancedMesh.ts'
import {
  asksTransparentShadow,
  castsFrosted,
  castsIntoMaps,
} from '../../../materials/surface/transparentShadow.ts'
import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import type { Waves } from '../../../../../sdk-core/src/fluids/waves.ts'
import { BOX_VALUES, boxTransform } from '../../../../../math/src/geometry/box.ts'
import { frustumExcludesBox } from '../../../../../math/src/geometry/frustum/box.ts'
import { FAR_PLANE_SLOT } from '../../../../../math/src/geometry/frustum/frustum.ts'
import type { WaterSurface } from '../../../../../sdk-core/src/fluids/waterSurface.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { createEngineCamera, type EngineCamera } from '../../../camera/engineCamera.ts'
import { readCameraWorld, resolveCameraWorld, type ViewCamera } from '../../../camera/world.ts'
import type { WaterSight } from '../../../physics/engine.ts'
import type { Engine } from '../../../session/engine/types.ts'
import { readHostBox } from '../../../scene/host/world/bounds.ts'
import { rootedUnder } from '../../../scene/host/world/rooted.ts'
import { copyWorldCamera } from '../../../session/world/camera.ts'
import { viewAspect } from '../../../session/world/raycast.ts'
import { drawnRect } from '../../../session/world/viewRect.ts'
import type { ViewRect, ViewSight } from '../../../session/world/views.ts'
import type { WorldSwitches } from '../../../session/world/switches.ts'
import type { LightsAhead } from '../../../session/world/lights.ts'
import { createSunFall, lightCasts } from './sightLights.ts'

/** What the sight of a world's water reads of it: its main view, those beside it, and its water's
 *  settings and module. */
type SightedWorld = {
  canvas: HTMLCanvasElement
  /** The world's camera, which the page may set again. */
  state: { readonly camera: Camera }
  runtime: {
    /** The open session, whose engine's mirrors and lights' slots are read; none before one. */
    readonly explorer:
      { readonly engine: Pick<Engine, 'mirrorSight' | 'lightSlot'> } | null | undefined
    /** The world's lights as they stand ahead of their sync (`createWorldLights`). */
    lightsAhead(): LightsAhead
  }
  views: { mainRect(): ViewRect | undefined; sights(): readonly ViewSight[] }
  switches: Pick<WorldSwitches, 'families' | 'held'>
}

/** A far and a near plane no point fails. */
const ANY_DEPTH = [0, 0, 0, 1, 0, 0, 0, 1]

const isThinWater = (material: Material) => isWaterGraph(material.graph?.outputs)
const isThin = ({ material }: Mesh) =>
  Array.isArray(material) ? material.some(isThinWater) : isThinWater(material)

/** How far the waves carry a point from its place at rest, metres. */
function reachOf(waves: Waves) {
  let reach = 0
  for (let w = 0; w < waves.count; w++) reach += waves.amplitude[w] + waves.lateral[w]
  return reach
}

/** Reads the engine camera a view is drawn with: `page`'s camera, over `rect` of `canvas`. Its own
 *  camera, engine camera and rectangle are rewritten by each view; it keeps nothing of the page's, so
 *  that a view or a camera removed since is not held here. */
function createViewEye() {
  const session: ViewCamera = new Camera('perspective'), // as a session's own: a page's is copied onto it
    eye = createEngineCamera(),
    picture: ViewRect = { x: 0, y: 0, width: 0, height: 0 },
    ownSet = session._viewSet
  return (page: Camera, canvas: HTMLCanvasElement, rect: ViewRect | undefined) => {
    copyWorldCamera(page, session, viewAspect(canvas, drawnRect(canvas, rect, page, picture)))
    const { planes } = readCameraWorld(eye, session)
    session.drawnFrom = undefined
    session._viewSet = eye.viewSet = ownSet
    // An orthographic view works out its depth range as it is drawn (`cutViewOrthoAutoPlanes`).
    if (page.projection === 'orthographic') planes.set(ANY_DEPTH, 4 * FAR_PLANE_SLOT)
    return eye
  }
}

/** Whether `material` casts a shadow: into the shadow maps (`castsIntoMaps`), or by its transparency
 *  (`asksTransparentShadow`). A thin water casts none. */
const materialCasts = (material: Material) =>
  !isThinWater(material) &&
  (castsIntoMaps({ transparent: material.transparent, frosted: castsFrosted(material) }) ||
    asksTransparentShadow(material))

/** Whether a mesh has a placement drawn: an instanced one, one it shows (`setVisibleAt`). */
function placed(mesh: Mesh) {
  const { isInstancedMesh } = mesh as { isInstancedMesh?: boolean }
  if (!isInstancedMesh) return true
  const instanced = mesh as unknown as InstancedMesh
  for (let k = 0; k < instanced.count; k++) if (instanced.getVisibleAt(k)) return true
  return false
}

/** Whether one of `meshes` that `surface` carries casts a shadow, which a view may show without it. */
function castBy(meshes: ReadonlySet<Mesh>, surface: WaterSurface) {
  for (const mesh of meshes) {
    if (mesh.waves !== surface || !mesh.castShadow) continue
    const { material } = mesh
    if (!(Array.isArray(material) ? material.some(materialCasts) : materialCasts(material)))
      continue
    if ((mesh.castHiddenShadow || rootedUnder(mesh, null, true)) && placed(mesh)) return true
  }
  return false
}

/** The box of a mesh in the world, rewritten by each one asked. */
const box = new Float64Array(BOX_VALUES)

/** Whether the frustum `planes` meets the box of `mesh`, grown by `reach` metres each way, and by
 *  `floor` metres down. The placements of an instanced mesh have no box held: it is met. */
function meets(planes: Float64Array, mesh: Mesh, reach: number, floor: number) {
  if ((mesh as { isInstancedMesh?: boolean }).isInstancedMesh) return placed(mesh)
  const local = mesh.localBounds()
  if (!local) return false
  readHostBox(local, box, 0)
  boxTransform(box, 0, box, 0, resolveCameraWorld(mesh).matrixWorld.elements)
  for (let k = 0; k < BOX_VALUES; k++) box[k] += k < 3 ? -reach : reach
  box[1] -= floor
  return !frustumExcludesBox(planes, box[0], box[1], box[2], box[3], box[4], box[5])
}

/** How the water asked about moves its meshes: whether its waves do, whether thin water is drawn,
 *  whether its ripples move it, how far the waves carry a point (`reachOf`), and how far under a thin
 *  water its light patterns reach (`thinWaterCausticsDepth`). Rewritten by each ask. */
const moved = { waved: false, thin: false, rippling: false, reach: 0, floor: 0 }

/** Whether `mesh` or a node above it is one of `hidden`. */
function hiddenBy(hidden: readonly Object3D[], mesh: Mesh) {
  for (let node: Object3D | null = mesh; node; node = node.parent)
    if (hidden.includes(node)) return true
  return false
}

/** Whether the frustum `planes` meets a visible one of `meshes` that moves (`moved`), carried by
 *  `surface` or by no waves, and none of `hidden`, the objects the view leaves out. */
function shows(
  planes: Float64Array,
  meshes: ReadonlySet<Mesh>,
  surface: WaterSurface,
  hidden?: readonly Object3D[],
) {
  for (const mesh of meshes) {
    if (mesh.waves && mesh.waves !== surface) continue
    const waved = !!mesh.waves && moved.waved,
      thin = isThin(mesh)
    if (!(thin ? moved.thin && (waved || moved.rippling) : waved)) continue
    if (!rootedUnder(mesh, null, true) || (hidden?.length && hiddenBy(hidden, mesh))) continue
    if (meets(planes, mesh, waved ? moved.reach : 0, thin ? moved.floor : 0)) return true
  }
  return false
}

/** Whether a mirror the main view `main` sees shows one of `meshes` move (`shows`): the views beside
 *  it have none. A world without mirrors is one read. */
function mirrored(
  engine: Pick<Engine, 'mirrorSight'> | undefined,
  main: EngineCamera,
  meshes: ReadonlySet<Mesh>,
  surface: WaterSurface,
) {
  for (let at = 0, seen; (seen = engine?.mirrorSight(at, main)) !== undefined; at++)
    if (seen && shows(seen.planes, meshes, surface, seen.hidden)) return true
  return false
}

/**
 * WHETHER A VIEW SHOWS WATER THAT MOVES: what the water of a world runs and asks its frames by
 * (`../../../physics/worldPhysics.ts`). A mesh that holds the water's surface moves by its waves, and
 * a thin water by its fine ripples too — the light patterns on its floor follow either —; a thin
 * water nothing draws, its module or its setting off, does not. It is seen where the frustum of the
 * main view, or of a view beside it, meets its box, grown by what the waves carry it and down to
 * the floor its light patterns fall on, where a sun draws them; or of what a mirror of the main view shows. One that
 * casts a shadow moves unseen too. Asked at each
 * frame of a world of water alone: a view's planes are read once, whatever its meshes, and what reads
 * them is made by the first ask.
 *
 * THE `waterSight` FAMILY (`session/host/families.ts`), fetched by the first frame of a world of
 * water that asks (`waterSightOf`, `session/world/worldParts.ts`): no other world downloads it.
 */
export function createWaterSight(world: SightedWorld): WaterSight {
  const { canvas, state, runtime, views, switches } = world
  const { thinWater } = switches.families
  const engine = () => runtime.explorer?.engine,
    sunFall = createSunFall(engine)
  let eyeOf: ReturnType<typeof createViewEye> | undefined
  const rippling = () =>
    thinWater.get('thinWaterRipples') &&
    thinWater.get('thinWaterRipplesStrength') > 0 &&
    thinWater.get('thinWaterRipplesSpeed') > 0
  const thinDrawn = () => switches.held.waterGate?.drawn !== false && thinWater.get('thinWater')
  const shadowed = () =>
    shadowsRun(switches.held) && switches.families.shadows.get('shadowQuality') > 0
  const patterned = () =>
    thinWater.get('thinWaterCaustics') &&
    shadowed() &&
    sunFall(runtime.lightsAhead()) >= CAUSTIC_LEAST_FALL
  return (meshes, surface) => {
    const { waveModel } = surface
    moved.waved = waveModel.crest > 0
    moved.thin = thinDrawn()
    moved.rippling = moved.thin && rippling()
    if (!moved.waved && !moved.rippling) return false
    if (moved.waved && shadowed() && castBy(meshes, surface) && lightCasts(runtime.lightsAhead()))
      return true
    eyeOf ??= createViewEye()
    moved.reach = reachOf(waveModel)
    moved.floor = patterned() ? thinWater.get('thinWaterCausticsDepth') : 0
    const main = eyeOf(state.camera, canvas, views.mainRect())
    if (shows(main.planes, meshes, surface) || mirrored(engine(), main, meshes, surface))
      return true
    for (const sight of views.sights())
      if (shows(eyeOf(sight.camera, sight.canvas, sight.viewport).planes, meshes, surface))
        return true
    return false
  }
}
