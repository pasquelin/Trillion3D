// The sky light's field-sky occlusion of the image, the sky's code's: drawn only where its gate
// holds, which reads a sky light the sky's code alone holds (`DistanceFieldFrameState.skyLight`,
// `holdSkyLight`). Its gate and what the fog and the lit key read of it stay read side
// (`frame/render/encodeSkyOcclusion.ts`).
import { stampRecord, type StampKind } from '../../../gpu/core/stampOnSubmit.ts'
import { occlusionDistances } from '../../../../../sdk-core/src/lighting/worldField.ts'
import type { EngineCamera } from '../../../camera/engineCamera.ts'
import {
  encodeFieldSkyOcclusion,
  type DfaoInputs,
} from '../../../lighting/distanceField/ao/frame.ts'
import type { DfaoImage } from '../../../lighting/distanceField/ao/params.ts'
import { writeDfaoRead } from '../../../lighting/distanceField/ao/readWgsl.ts'
import {
  releaseSkyOcclusion,
  type SkyOcclusionRead,
  type SkyOcclusionState,
} from '../../../lighting/distanceField/ao/state.ts'
import { NO_SKY_LIGHT_OCCLUSION, type SkyLightOcclusionUse } from '../skyLight/read.ts'
import { shadowsCode } from '../../shadows/engine.ts'
import { noiseFrame } from '../../../frame/render/noiseFrame.ts'
import { describeImage } from '../../../frame/backend/helpers.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import {
  cameraSeen,
  previousCameraOf,
  type CameraImage,
} from '../../../frame/backend/state/previousCamera.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'
import { skyOcclusionGate, sourcesOf } from '../../../frame/render/encodeSkyOcclusion.ts'

/** The image described to the occlusion, rewritten each image: it names the session's targets'
 *  sizes and camera until its close puts it back (`frameRecord`). */
const image = frameRecord<DfaoImage>({
  view: [0, 0],
  extent: [0, 0],
  viewProjection: [],
  previousViewProjection: [],
  world: [],
  projection: [],
  near: 0,
  far: 0,
  perspective: true,
  frame: 0,
  temporalIndex: 0,
  velocity: false,
})

/** What the occlusion is given, written over at each image (`frameRecord`) and let go once it is
 *  encoded: no resource of an image named past it. */
const inputs: DfaoInputs = frameRecord<DfaoInputs>({
  depth: undefined as never,
  surfaceNormals: undefined as never,
  vectors: undefined,
  field: undefined,
  objects: undefined,
  settings: undefined as never,
  image,
  distances: { object: 0, global: 0 },
  historyCut: false,
  skyShadows: undefined,
})

/** What each state left the lighting last: a record made again only where what it says moved, so
 *  a reader that tells a change by the record still does, and a still view makes none. */
const left = new WeakMap<
  SkyOcclusionState,
  { read: SkyOcclusionRead | undefined; use: SkyLightOcclusionUse | undefined }
>()

/** The buffers the lit pass reads the image from: those `state` left last while they are the same. */
function readOf(state: SkyOcclusionState, bent: GPUBuffer, params: GPUBuffer) {
  let held = left.get(state)
  if (!held) left.set(state, (held = { read: undefined, use: undefined }))
  if (held.read?.bent !== bent || held.read.params !== params) held.read = { bent, params }
  return held.read
}

/** How the sky light applies the occlusion: what `state` left last while it is the same. */
function useOf(state: SkyOcclusionState, specularMode: number, specularStrength: number) {
  const held = left.get(state)!
  let use = held.use
  if (use?.specularMode !== specularMode || use.specularStrength !== specularStrength)
    held.use = use = { applied: true, specularMode, specularStrength }
  return use
}

/** The image described to the occlusion, from the camera and the frame's targets. */
function describe(
  rt: WebgpuPagesRuntime,
  cam: EngineCamera,
  before: CameraImage | undefined,
  velocity: boolean,
) {
  describeImage(image, rt, cam)
  image.viewProjection = cam.viewProjection
  image.previousViewProjection = before?.viewProjection ?? cam.viewProjection
  image.frame = rt.run.frame
  image.temporalIndex = noiseFrame(rt) & 3
  image.velocity = velocity
  return image
}

/** What an image stamps of the sky occlusion's history: its number and the cut revision it was
 *  drawn under, none written yet (`seen` -1). */
type SkyStamp = { seen: number; revision: number }
const SKY_STAMP: StampKind<SkyOcclusionState, SkyStamp> = {
  make: () => ({ seen: -1, revision: 0 }),
  clear: (record) => void (record.seen = -1),
  apply(state, record) {
    if (record.seen < 0) return
    state.seen = record.seen
    state.revision = record.revision
  },
}

/**
 * THE SKY LIGHT'S FIELD-SKY OCCLUSION OF THE IMAGE, drawn where its gate holds (`skyOcclusionGate`) and no
 * bounce lights the pixels — the bounce program's probes carry the sky themselves, its program applies no occlusion —, after
 * the distance fields' update (`encodeDistanceFields`) and the depth pyramid the image built, before the last write of the sky
 * light's read uniform (`writeSkyLightParams`, `encodePreLight`), whose occlusion words only the lighting reads: the surface imprints
 * and the bounce, before, read its light and cube words alone. It leaves the buffers the lit pass reads the image from, their
 * uniform and how the light applies it on the state (`DistanceFieldFrameState.occlusion`); none, and the resources given
 * back, where the gate fails.
 */
export function encodeSkyOcclusion(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
) {
  const state = rt.distanceFields?.occlusion
  if (!state) return
  state.read = undefined
  state.use = NO_SKY_LIGHT_OCCLUSION
  const gate = rt.bounce.wanted ? undefined : skyOcclusionGate(rt, false)
  const device = gate && sourcesOf(rt, true, inputs)
  if (!gate || !device) return releaseSkyOcclusion(state)
  const { scene, part, settings } = gate
  // The camera the history's image was drawn with: the view's, where that image is the one before; a history that skipped an
  // image holds none and starts again, as after a cut.
  const before = cameraSeen(previousCameraOf(rt), state.seen)
  const cut = rt.run.gate.temporalRevision !== state.revision || !before
  const drawn = describe(rt, cam, before, !!inputs.vectors)
  inputs.field = scene
  inputs.objects = scene.meshes.generation > 0 ? scene.meshes : undefined
  inputs.settings = settings
  inputs.image = drawn
  occlusionDistances(rt.distanceFields!.settings, part.light.occlusionMaxDistance, inputs.distances)
  inputs.historyCut = cut
  inputs.skyShadows = shadowsCode()?.capsuleSkyShadows(rt, cam)
  const view = encodeFieldSkyOcclusion(state.dfao, device, encoder, inputs)
  // Nothing of the image named past its encode: its targets, its fields, the sky's shadows (the
  // capsules' callback).
  inputs.depth = inputs.surfaceNormals = undefined as never
  inputs.vectors = inputs.field = inputs.objects = inputs.skyShadows = undefined
  // The image the history was drawn at and the cut revision it was drawn under, once it is
  // submitted (`stampFor`): an image dropped leaves both, its retry cut where the view was.
  const next = stampRecord(encoder, state, SKY_STAMP)
  next.seen = rt.run.images
  next.revision = rt.run.gate.temporalRevision
  if (!view) return
  writeDfaoRead(state.dfaoRead, drawn, settings)
  device.queue.writeBuffer(view.readParams, 0, state.dfaoRead)
  state.read = readOf(state, view.packed, view.readParams)
  state.use = useOf(state, settings.specularMode, settings.specularStrength)
}
