import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { isWaterGraph } from '../../../../sdk-core/src/world/material/graph/outputs.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { Waves } from '../../../../sdk-core/src/fluids/waves.ts'
import { BOX_VALUES, boxTransform } from '../../../../math/src/geometry/box.ts'
import { frustumExcludesBox } from '../../../../math/src/geometry/frustum/box.ts'
import { FAR_PLANE_SLOT } from '../../../../math/src/geometry/frustum/frustum.ts'
import { createEngineCamera } from '../../camera/engineCamera.ts'
import { readCameraWorld, resolveCameraWorld } from '../../camera/world.ts'
import type { WaterSight } from '../../physics/engine.ts'
import { readHostBox } from '../../scene/host/world/bounds.ts'
import { rootedUnder } from '../../scene/host/world/rooted.ts'
import { copyWorldCamera } from './camera.ts'
import { viewAspect } from './raycast.ts'
import { drawnRect } from './viewRect.ts'
import type { ViewRect, ViewSight } from './views.ts'
import type { WorldSwitches } from './switches.ts'

/** What the sight of a world's water reads of it: its main view, those beside it, and its water's
 *  settings and module. */
type SightedWorld = {
  canvas: HTMLCanvasElement
  camera: () => Camera
  views: { mainRect(): ViewRect | undefined; sights(): readonly ViewSight[] }
  switches: Pick<WorldSwitches, 'families' | 'held'>
}

/** A far and a near plane no point fails. */
const ANY_DEPTH = [0, 0, 0, 1, 0, 0, 0, 1]

const isThinWater = (material: Material) => isWaterGraph(material.graph?.outputs)

/** How far the waves carry a point from its place at rest, metres. */
function reachOf(waves: Waves) {
  let reach = 0
  for (let w = 0; w < waves.count; w++) reach += waves.amplitude[w] + waves.lateral[w]
  return reach
}

/**
 * WHETHER A VIEW SHOWS WATER THAT MOVES: what the water of a world runs and asks its frames by
 * (`../../physics/worldPhysics.ts`). A mesh that holds the water's surface moves by its waves, and
 * a thin water by its fine ripples too — the light patterns on its floor follow either —; a thin
 * water nothing draws, its module or its setting off, does not. It is seen where the frustum of the
 * main view, or of a view beside it, meets its box, grown by what the waves carry it.
 */
export function createWaterSight({ canvas, camera, views, switches }: SightedWorld): WaterSight {
  const { thinWater } = switches.families,
    session = new Camera('perspective'), // as a session's own: a page's is copied onto it
    eye = createEngineCamera(),
    picture: ViewRect = { x: 0, y: 0, width: 0, height: 0 },
    box = new Float64Array(BOX_VALUES)
  const rippling = () =>
    thinWater.get('thinWaterRipples') &&
    thinWater.get('thinWaterRipplesStrength') > 0 &&
    thinWater.get('thinWaterRipplesSpeed') > 0
  const moves = ({ material }: Mesh, waves: Waves) => {
    const thin = Array.isArray(material) ? material.some(isThinWater) : isThinWater(material)
    if (!thin) return waves.crest > 0
    if (switches.held.waterGate?.drawn === false || !thinWater.get('thinWater')) return false
    return waves.crest > 0 || rippling()
  }
  const meets = (page: Camera, of: HTMLCanvasElement, rect: ViewRect | undefined) => {
    copyWorldCamera(page, session, viewAspect(of, drawnRect(of, rect, page, picture)))
    const { planes } = readCameraWorld(eye, session)
    // An orthographic view works out its depth range as it is drawn (`cutViewOrthoAutoPlanes`).
    if (page.projection === 'orthographic') planes.set(ANY_DEPTH, 4 * FAR_PLANE_SLOT)
    return !frustumExcludesBox(planes, box[0], box[1], box[2], box[3], box[4], box[5])
  }
  return (mesh, surface) => {
    const waves = surface.waveModel,
      local = mesh.localBounds()
    if (!local || !moves(mesh, waves) || !rootedUnder(mesh, null, true)) return false
    readHostBox(local, box, 0)
    boxTransform(box, 0, box, 0, resolveCameraWorld(mesh).matrixWorld.elements)
    const reach = reachOf(waves)
    for (let k = 0; k < BOX_VALUES; k++) box[k] += k < 3 ? -reach : reach
    if (meets(camera(), canvas, views.mainRect())) return true
    for (const sight of views.sights())
      if (meets(sight.camera, sight.canvas, sight.viewport)) return true
    return false
  }
}
