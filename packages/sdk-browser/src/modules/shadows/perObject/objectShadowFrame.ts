import { normalizeVector3OrZero } from '../../../../../math/src/vector/vector.ts'
import type { EngineCamera } from '../../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { foldsProfiles } from '../../../gpu/core/objectShadowRead.ts'
import { viewKey } from '../../../frame/backend/state/viewKey.ts'
import type { SceneLight } from '../../../../../sdk-core/src/scene/light/contracts.ts'
import {
  objectShadowAtlasesOf,
  releaseObjectShadowAtlases,
  type ObjectShadowAtlases,
} from './objectShadowAtlas.ts'
import { objectShadowSettingsOf, objectShadowSubjectsOf } from './objectShadowFeed.ts'
import { releaseObjectShadowDraw } from '../../../blend/objectShadow/objectShadowDraw.ts'
import {
  createObjectShadowProjector,
  releaseObjectShadowProjector,
  type ObjectShadowProjector,
  type ProjectionImage,
  type ProjectorInputs,
} from './objectShadowProject.ts'
import { translucentAtlasSide } from './objectShadowSize.ts'
import type { ObjectShadowSettings } from '../../../lighting/shadows/perObject/translucentShadowRules.ts'
import type { ObjectShadowSubject } from './objectShadowSubjects.ts'

/**
 * THE TRANSLUCENT OBJECT SHADOWS OF AN IMAGE: for the lights the shadow plan projects, the subjects the scene gives (`objectShadowSubjectsOf`), their
 * atlases (`objectShadowAtlasesOf`), and the projection that reads them back into the lights' masks (`createObjectShadowProjector`). The image's frame
 * replaces the last one's, whose buffers are retired. With no caster (the volumetric shadows' switch off and no surface that asks its shadow), or no subject, nothing is made and nothing is held. The frame record,
 * the suns' entries and the projector belong to the view and are refilled each image.
 */

export interface ObjectShadowFrame {
  readonly projector: ObjectShadowProjector
  readonly atlases: ObjectShadowAtlases
  readonly subjects: readonly ObjectShadowSubject[]
  /** The suns of the frame by the light's id in the plan (`ObjectShadowSubject.lightId`): the rank of its record in the projection, which is also the layer of the suns' mask it is read from and
   *  what its shadow slice names (`shadowSliceOf`), and the direction it shines in. The translucent surfaces read their own shadow from the sun's subject (`blend/objectShadow/objectShadowSelf.ts`). */
  readonly suns: ReadonlyMap<
    number,
    {
      readonly rank: number
      /** The sun's place in the lights buffer the programs walk (`LightStore.slotOf`), which the translucent surfaces read its colour from. */
      readonly slot: number
      readonly direction: readonly [number, number, number]
    }
  >
  /** Whether the depth pass filled this image's atlases (`encodeObjectShadowDepths`): the projections read nothing before, as the atlases then hold a past image's. */
  drawn: boolean
  /** The settings the subjects were sized by, which the hold compares (`objectShadowHoldKey`). */
  readonly settings?: ObjectShadowSettings
  /** What the hold compares the frame to: the last tuple it held and the count of the times it changed, kept by the view. */
  readonly hold: ObjectShadowHold
}

/** The tuple of values a frame's masks are made of and how many times it moved (`objectShadowHoldKey`). */
interface ObjectShadowHold {
  readonly tuple: number[]
  epoch: number
}

/** A record whose fields are written in place. */
type Written<T> = { -readonly [K in keyof T]: T[K] }

/** What a view keeps of its frame from one image to the next: the frame, the suns and their entries, and what the projector is
 *  handed (`createObjectShadowProjector`), refilled each image. */
interface Kept {
  frame: Written<ObjectShadowFrame> | undefined
  readonly suns: Map<number, { rank: number; slot: number; direction: [number, number, number] }>
  readonly entries: { rank: number; slot: number; direction: [number, number, number] }[]
  readonly inputs: Written<Omit<ProjectorInputs, 'image'>> & {
    readonly image: Written<ProjectionImage>
  }
}

/** The view's record, made at its first frame. */
function keptOf(key: object, device: GPUDevice): Kept {
  let keep = kept.get(key)
  if (!keep) {
    const suns: Kept['suns'] = new Map()
    const image = {
      view: [0, 0] as readonly [number, number],
      projection: [] as ArrayLike<number>,
      world: [] as ArrayLike<number>,
      perspective: false,
      near: 0,
      far: 0,
    }
    const inputs = {
      key,
      device,
      image,
      depth: undefined as never,
      array: undefined as never,
      subjects: [],
      slots: [],
      suns,
      eye: [0, 0, 0],
      atlasSide: 0,
    }
    kept.set(key, (keep = { frame: undefined, suns, entries: [], inputs }))
  }
  return keep
}

/** The suns of `lights` by their light's id into `keep.suns`, their entries held. */
function keepSuns(rt: WebgpuPagesRuntime, keep: Kept, lights: readonly ProjectedLight[]) {
  const { suns, entries } = keep
  suns.clear()
  let sunCount = 0
  for (let rank = 0; rank < lights.length; rank++) {
    const { light, mapId } = lights[rank]!
    if (light.kind !== 'directional') continue
    const entry = (entries[sunCount] ??= { rank: 0, slot: 0, direction: [0, 0, 0] })
    sunCount++
    entry.rank = rank
    entry.slot = rt.lights.store.slotOf(light.id)
    normalizeVector3OrZero(entry.direction, light.direction ?? DOWN, Number.MIN_VALUE)
    suns.set(mapId, entry)
  }
}

/** The image the projection reads, written into `image`: the size drawn and the camera. */
function keepImage(image: Kept['inputs']['image'], rt: WebgpuPagesRuntime, cam: EngineCamera) {
  image.view = rt.gpu.targetSize
  image.projection = cam.projection
  image.world = cam.world
  image.perspective = cam.perspective > 0.5
  image.near = cam.near
  image.far = cam.far
}

/** A sun's direction where its light names none. */
const DOWN = [0, -1, 0] as const
const kept = new WeakMap<object, Kept>()

/** Lets go of the view's frame, atlases and projection buffers (retired: the image's commands may still name them). */
export function releaseObjectShadows(gpu: { viewKey?: object }) {
  kept.delete(viewKey(gpu))
  releaseObjectShadowAtlases(gpu)
  releaseObjectShadowProjector(viewKey(gpu))
}

/** A light the plan projects: its scene record and its id in the plan. */
export interface ProjectedLight {
  readonly light: SceneLight
  readonly mapId: number
}

/**
 * The frame of this image, or none: made from the lights the plan projects. `depth` is the image's depth pyramid (the projection reads its level 0).
 * `on` is whether the object shadows are made, read once for the image by the caller (`objectShadowsOn`).
 */
export function objectShadowFrameOf(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  cam: EngineCamera,
  lights: readonly ProjectedLight[],
  depth: Parameters<typeof createObjectShadowProjector>[0]['depth'] | undefined,
  on: boolean,
): ObjectShadowFrame | undefined {
  const key = viewKey(rt.gpu)
  // The object shadows off let go of the view's atlases and buffers and of the depth pass's; the table of the light profiles stays while the programs in place read them from it.
  if (!on) {
    releaseObjectShadows(rt.gpu)
    releaseObjectShadowDraw(rt, foldsProfiles(rt.vis.blendPipelines?.objectShadowRead))
    return undefined
  }
  if (!depth) {
    releaseObjectShadowAtlases(rt.gpu)
    return undefined
  }
  const side = device.limits.maxTextureDimension2D
  const found = objectShadowSubjectsOf(rt, cam, lights, side)
  const settings = objectShadowSettingsOf(rt, side)
  const atlasSide = translucentAtlasSide(settings)
  const atlases = found ? objectShadowAtlasesOf(rt, device, found.subjects, atlasSide) : undefined
  if (!found || !atlases) {
    releaseObjectShadowAtlases(rt.gpu)
    return undefined
  }
  const keep = keptOf(key, device)
  keepSuns(rt, keep, lights)
  const { inputs, suns } = keep
  keepImage(inputs.image, rt, cam)
  inputs.device = device
  inputs.depth = depth
  inputs.array = atlases.array
  inputs.subjects = found.subjects
  inputs.slots = atlases.slots
  inputs.eye = found.view.origin
  inputs.atlasSide = atlasSide
  const projector = createObjectShadowProjector(inputs)
  const frame = (keep.frame ??= {
    projector,
    atlases,
    subjects: found.subjects,
    suns,
    drawn: false,
    settings,
    hold: { tuple: [], epoch: 0 },
  })
  frame.settings = settings
  frame.projector = projector
  frame.atlases = atlases
  frame.subjects = found.subjects
  frame.drawn = false
  return frame
}
