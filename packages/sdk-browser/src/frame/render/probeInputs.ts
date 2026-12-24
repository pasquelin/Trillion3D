import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { WORLD_TIME, clockMoves } from '../../materials/graph/clocks.ts'
import { cloudMaterialReadsTime } from '../../../../sdk-core/src/modules/sky/cloudMaterial.ts'
import type { CloudPart } from '../../../../sdk-core/src/modules/sky/engine.ts'
import { cloudShadowOfLight } from '../../../../sdk-core/src/scene/light/lightCloudShadow.ts'
import type { SceneLight } from '../../../../sdk-core/src/scene/light/contracts.ts'
import { skyCode } from '../../modules/sky/engine.ts'
import { atlasOn } from '../../lighting/surfaceAtlas/frame.ts'
import { castersSettling } from '../prepare/castersSettling.ts'

/** What the bounce's probes read of the image, as the last image left it (`probeInputsMoved`). */
export type ProbeInputs = {
  scene: number
  resources: number
  pages: number
  waiting: boolean
  busy: boolean
}

/** What no image has left yet: the first image is a move. */
export const newProbeInputs = (): ProbeInputs => ({
  scene: -1,
  resources: -1,
  pages: -1,
  waiting: false,
  busy: false,
})

/** What `probeInputsMoved` reads of the runtime. */
type InputsRuntime = Pick<WebgpuPagesRuntime, 'surfaceAtlas' | 'context' | 'vis'> & {
  run: Pick<WebgpuPagesRuntime['run'], 'gate' | 'pageArrayEpoch' | 'drawnTime'>
}

/**
 * WHETHER WHAT THE BOUNCE'S PROBES TRACE MOVED WITH NO RESTART SAID (#1598), since the image that left `seen`, which this one's
 * replace: the scene written — its world matrices, materials, source geometry — or its resources — a page, a texture, a buffer, a
 * field built — (`FrameRevisions`), a page that received or lost its bytes (`pageArrayEpoch`), the surface atlas set to work or done
 * with it — its light settling, requests unserved (`busy`): where it begins and once it ends, never at each image it lasts, which would
 * keep the probes' series open, so the image never still, and the atlas, which settles faster on a still image (`stillRuns`), never
 * done — or owing its imprints what landed, and the image it follows them (`landings.waiting`),
 * a graph of the classes drawn that reads a clock that moved (`graphsAnimated`, `clockMoves`), clouds that drift by the world's time
 * that moved where their shade reaches what the probes trace (`timed`, `cloudClock`), whatever the view shows of them, or a shadow
 * caster that moves or settles (`casting`, `castersSettling`), at each image it does: a skeleton's, a morph's or a crowd's pose writes no
 * scene, and its shadow crosses the atlas the probes trace while the atlas stays at work. Each changes the light a probe's rays
 * meet, where no change of the lights, no placement that moved restarts the series: the pools trace every probe again
 * (`BouncePool.inputsMoved`), twice.
 */
export function probeInputsMoved(
  rt: InputsRuntime,
  seen: ProbeInputs,
  timed: number,
  casting: boolean,
) {
  const { revisions } = rt.run.gate,
    atlas = rt.surfaceAtlas
  const waiting = !!atlas?.landings.waiting,
    busy = !!atlas?.busy
  const moved =
    seen.scene !== revisions.scene ||
    seen.resources !== revisions.resources ||
    seen.pages !== rt.run.pageArrayEpoch ||
    waiting ||
    seen.waiting ||
    busy !== seen.busy ||
    casting ||
    clockMoves(rt, rt.vis.graphsAnimated | timed)
  seen.scene = revisions.scene
  seen.resources = revisions.resources
  seen.pages = rt.run.pageArrayEpoch
  seen.waiting = waiting
  seen.busy = busy
  return moved
}

/** The air's lights as the store holds them, the first and the second (`atmosphereLight`). */
type AirLights = { atmosphereLight(index: number): SceneLight | undefined }

/**
 * The clock the probes' traces read besides the materials' (`timeReadOf`'s mask): the world's time where the sky's clouds drift and
 * flash by it (`cloudMaterialReadsTime`) and their shade reaches what the probes trace — the surface atlas lit through the clouds
 * (`surfaceAtlasDirectLightingCloudTransmittance`, `atlas` its settings, none where it is off) by one of the air's lights that casts
 * their shadows (`castCloudShadows`) —; none else. The sky light's cube the clouds are captured in is the sky's epoch's
 * (`restartOnLightChange`), the light patterns' clocks their atlas's changes'.
 */
export function cloudClock(
  clouds: CloudPart | undefined,
  atlas: { surfaceAtlasDirectLightingCloudTransmittance: boolean } | undefined,
  lights: AirLights,
) {
  if (!clouds || !atlas?.surfaceAtlasDirectLightingCloudTransmittance) return 0
  if (!cloudMaterialReadsTime(clouds.material)) return 0
  for (let index = 0; index < 2; index++) {
    const light = lights.atmosphereLight(index)
    if (light && cloudShadowOfLight(light).castCloudShadows) return WORLD_TIME
  }
  return 0
}

/** `cloudClock` read of the image: the sky word's clouds (`skyCode`, none while its code is absent), the surface atlas where it runs. */
const timedInputs = (rt: WebgpuPagesRuntime) =>
  cloudClock(
    skyCode()?.skyStateOf(rt)?.sky?.clouds,
    rt.surfaceAtlas && atlasOn(rt) ? rt.surfaceAtlas.settings : undefined,
    rt.lights.store,
  )

/** The pools of the bounce's probes — the world's, the translucent light volume's, the diffuse grid's — told where what they trace
 *  moved (`probeInputsMoved`). */
export function followProbeInputs(rt: WebgpuPagesRuntime, probes: { inputsMoved(): void }) {
  if (!probeInputsMoved(rt, rt.bounce.inputs, timedInputs(rt), castersSettling(rt))) return
  probes.inputsMoved()
  rt.bounce.translucency?.probes?.inputsMoved()
  rt.bounce.diffuseGrid?.probes?.inputsMoved()
}
