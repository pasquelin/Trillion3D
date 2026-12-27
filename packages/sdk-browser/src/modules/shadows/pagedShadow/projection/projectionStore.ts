/**
 * WHAT A SET'S PROJECTION HOLDS (`projectionPass.ts`): its view uniform, its groups and the bytes they take, made before
 * the frame's lists and freed with the set; and the engine's blue noise it reads, the device's, never freed with a set.
 */
import { heldGroup, type HeldGroup } from '../../../../gpu/bind/bindIdentity.ts'
import { blueNoiseNow } from '../../../../gpu/noise/blueNoiseTextures.ts'
import { PAGED_SHADOW_PROJECTION_VIEW_BYTES } from '../../../../lighting/shadows/pagedShadow/projection/projectionView.ts'
import {
  pagedShadowFrameSetHeld,
  type PagedShadowPerFrameSet,
  type PagedShadowResources,
} from '../../../../lighting/shadows/pagedShadow/resources.ts'
import type { ViewWords } from './projectionViewWrite.ts'
import type { PerLightLights } from './perLightPass.ts'
import type { PagedShadowVisualizeRequest } from './visualizePass.ts'
import { sizedBuffer } from '../../../../gpu/core/sizedBuffer.ts'
import { uniformBuffer } from '../../../../gpu/core/uniformBlock.ts'

/** What a set's projection holds (`pagedShadowProjectionReserve`), freed with the set
 *  (`releasePagedShadowProjection`): never shared by two sessions on one device. The engine projects its
 *  opaque surfaces into its mask each frame: one view uniform, and a pass group. */
export interface PagedShadowProjectionState {
  uniform?: GPUBuffer
  /** Group 0 over the tables of a frame set and the layout (`pagedShadowPerFrameSet`), the two sets in
   *  turn. */
  tables: PagedShadowPerFrameSet<GPUBindGroup>
  /** The suns' and the local lights' pass groups over their layouts and the frame's views
   *  (`passGroupFor`). */
  suns: HeldGroup
  locals: HeldGroup
  /** The group of the suns' disks' pass over the opaque surfaces (`sunDisksProjection.ts`), made at its first frame. */
  sunDisks?: HeldGroup
  /** The view uniform's image, uploaded each frame, and its words. */
  staging: ArrayBuffer
  words: ViewWords
  /** The collection number of the toon extinctions the view uniform holds (`registeredToonProfiles`), none before they were uploaded. */
  toonRevision?: number
  /** The engine's blue noise view (`blueNoiseNow`), made at the device's first ask; none where the
   *  budget refused it. */
  blueNoiseView?: GPUTextureView
  /** The shadowed lights' grid (`lightGridWgsl.ts`) the local lights' pass writes and the lighting
   *  reads, as long as the light grid's view part at least. */
  lightGrid?: GPUBuffer
  /** What the per-light path holds (`perLightPass.ts`), made at the first frame that takes it. */
  perLight?: PagedShadowPerLightState
  /** What the paged shadow map views hold (`visualizePass.ts`), made at the first frame a view is on. */
  visualize?: PagedShadowVisualizeState
  /** What the thin water's sun projection holds (`waterSunProjection.ts`), made at the first frame that takes it. */
  water?: PagedShadowSunMaskState
  /** What the suns' projection on the nearest translucent layer holds (`frontSunProjection.ts`), made at the first frame that takes it. */
  front?: PagedShadowSunMaskState
}

/** What a set's paged shadow map views hold: the colour targets (the suns' sum, then the lights'), the words of the view, and the targets' size. */
interface PagedShadowVisualizeState {
  suns?: GPUTexture
  locals?: GPUTexture
  params: GPUBuffer
  width: number
  height: number
  /** The target the screen pass draws this frame with the request it was made for; none while no view ran. */
  result?: { view: GPUTextureView; request: PagedShadowVisualizeRequest }
}

/** A sun projection's mask past the opaque one's — the thin water's, the nearest translucent layer's —, a layer a sun of the frame
 *  at the target's size, and its pass group. */
export interface PagedShadowSunMaskState {
  mask?: GPUTexture
  view?: GPUTextureView
  group: HeldGroup
  /** The group of the suns' disks' pass into the mask (`sunDisksProjection.ts`), let go with it. */
  sunDisks?: HeldGroup
}

/** What the per-light path holds (`pagedShadowPerLightState`): its records, their group and the frame's lights while the
 *  frame takes the path. Its mask is the set's (`PagedShadowMask.perLight`, `../../../../lighting/shadows/pagedShadow/frame/pagedShadowMask.ts`). */
export interface PagedShadowPerLightState {
  /** The lights' records (`perLightRecord.ts`), the words they are uploaded from and the same words as the integers the
   *  rectangles are written in. */
  records?: GPUBuffer
  words: Uint32Array<ArrayBuffer>
  ints: Int32Array<ArrayBuffer>
  /** The byte offset of each record, which the dispatch and the draw bind at. */
  offsets: Uint32Array<ArrayBuffer>
  /** The projection's group. */
  projection: HeldGroup
  /** This frame's lights (`beginPerLightFrame`); none while the frame takes the one-pass path. */
  frame?: PerLightLights
}

/** Makes the projection view uniform of `res`, where it holds none, and takes the device's blue noise
 *  (`blueNoiseView`, none where it was refused: `projectionReady`): before the frame's lists, so
 *  that they never take the room they need. */
export function pagedShadowProjectionReserve(device: GPUDevice, res: PagedShadowResources) {
  const state = projectionState(res)
  state.uniform ??= uniformBuffer(
    device,
    'pagedShadow.projection.view',
    PAGED_SHADOW_PROJECTION_VIEW_BYTES,
  )
  state.blueNoiseView ??= blueNoiseNow(device)?.view
  return state
}

/** The shadowed lights' grid of `state` for a light grid whose view part takes `words` words, grown by the
 *  engine's one rule (`sizedBuffer`). */
export const pagedShadowLightGridFor = (
  device: GPUDevice,
  state: PagedShadowProjectionState,
  words: number,
) =>
  (state.lightGrid = sizedBuffer(
    device,
    state.lightGrid,
    words * 4,
    GPUBufferUsage.STORAGE,
    'pagedShadow.projection.lightGrid',
  ))

/** Whether the projection of `state` can run: the engine's blue noise texture is made (it holds
 *  the stand-in until its file lands). */
export const projectionReady = (state: PagedShadowProjectionState) => !!state.blueNoiseView

/** A sun mask past the opaque one's (`PagedShadowSunMaskState`): the thin water's, the nearest translucent layer's. */
export type PagedShadowSunMaskKey = 'water' | 'front'

/** The sun projection state `key` of `state`, made at its first ask. */
export const pagedShadowSunMaskState = (
  state: PagedShadowProjectionState,
  key: PagedShadowSunMaskKey,
) => (state[key] ??= { group: heldGroup() })

/** The group of the suns' disks' pass of `state` over the opaque surfaces, or over the nearest translucent layer (`front`), made at its first ask. */
export const pagedShadowSunDisksGroup = (state: PagedShadowProjectionState, front: boolean) =>
  ((front ? pagedShadowSunMaskState(state, 'front') : state).sunDisks ??= heldGroup())

function projectionState(res: PagedShadowResources) {
  if (res.projection) return res.projection
  const staging = new ArrayBuffer(PAGED_SHADOW_PROJECTION_VIEW_BYTES)
  return (res.projection = {
    staging,
    tables: pagedShadowFrameSetHeld(),
    suns: heldGroup(),
    locals: heldGroup(),
    words: {
      f: new Float32Array(staging),
      u: new Uint32Array(staging),
      i: new Int32Array(staging),
    },
  })
}

/** The per-light state of `state`, made at its first ask. */
export const pagedShadowPerLightState = (state: PagedShadowProjectionState) =>
  (state.perLight ??= {
    words: new Uint32Array(0),
    ints: new Int32Array(0),
    offsets: new Uint32Array(0),
    projection: heldGroup(),
  })
