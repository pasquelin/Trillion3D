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

/** What a view keeps of its frame from one image to the next. */
interface Kept {
  frame: { -readonly [K in keyof ObjectShadowFrame]: ObjectShadowFrame[K] } | undefined
  readonly suns: Map<number, { rank: number; slot: number; direction: [number, number, number] }>
  readonly entries: { rank: number; slot: number; direction: [number, number, number] }[]
}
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
  let keep = kept.get(key)
  if (!keep) kept.set(key, (keep = { frame: undefined, suns: new Map(), entries: [] }))
  // The suns by their light's id, their entries held.
  const { suns, entries } = keep
  suns.clear()
  let sunCount = 0
  lights.forEach(({ light, mapId }, rank) => {
    if (light.kind !== 'directional') return
    const d = light.direction ?? [0, -1, 0]
    const entry = (entries[sunCount] ??= { rank: 0, slot: 0, direction: [0, 0, 0] })
    sunCount++
    entry.rank = rank
    entry.slot = rt.lights.store.slotOf(light.id)
    normalizeVector3OrZero(entry.direction, d, Number.MIN_VALUE)
    suns.set(mapId, entry)
  })
  const projector = createObjectShadowProjector({
    key,
    device,
    image: {
      view: rt.gpu.targetSize,
      projection: cam.projection,
      world: cam.world,
      perspective: cam.perspective > 0.5,
      near: cam.near,
      far: cam.far,
    },
    depth,
    array: atlases.array,
    subjects: found.subjects,
    slots: atlases.slots,
    suns,
    eye: found.view.origin,
    atlasSide,
  })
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
