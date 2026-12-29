import type { MeshField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import type { WorldFieldSettings } from '../../../../sdk-core/src/contracts/worldFieldOptions.ts'
import type { LandingGate } from '../deferred/compileLedger.ts'
import { createGlobalField, type GlobalFieldFrame } from './globalField.ts'
import { globalPipelinesOf } from './globalPipelines.ts'
import { createMeshFieldScene, type MeshFieldFrame } from './meshFieldScene.ts'
import type { EndedFields, RuntimeField } from './objectTracker.ts'
import { createNoGlobalField, globalReadLayoutEntries } from './view.ts'

/**
 * THE DISTANCE FIELDS OF A SCENE, the one object a session holds: the meshes' fields streamed into
 * their atlas and the placements that use them (`meshFieldScene.ts`), the world field
 * composited from them around the camera (`globalField.ts`), and the bindings a program that reads
 * the global field takes (`globalReadWgsl.ts`). A frame calls `update` on its encoder before any
 * pass that reads the field, and `submitted` once the encoder is submitted. While the field is off,
 * or the scene has no placement with a field, the bindings answer as a scene with no distance
 * field does. While the global field's passes compile — started ahead and swapped in as one set
 * (`startDistanceFieldPrograms`, `GlobalPipelines.swapped`): the session's first image waits for
 * them, no frame after it —, an image is drawn without the field, and their landing draws the view
 * again, once (`programLanded`): a view that came to rest meanwhile kept an
 * image the field never reached, its indirect light and its marched reflections missing till the
 * camera moved. Meanwhile the meshes cut at run time have their fields' builds asked
 * (`MeshFieldScene.ask`), which run beside the compile, where they began once the passes landed —
 * those the session opened on asked already as its preparation started
 * (`runtime/sessionFields.ts`).
 */

/** A frame's inputs: the cut's roots and the camera. */
export type DistanceFieldFrame = MeshFieldFrame &
  Omit<GlobalFieldFrame, 'origin' | 'occlusionDistance'>

/** The distance along an occlusion cone the global field answers for until a consumer sets it: the
 *  default for the farthest an occlusion reaches, in centimetres. */
export const DEFAULT_OCCLUSION_DISTANCE = 600

/** The distance fields of the scene whose meshes' fields are `fields`, and those `runtime` gives the meshes it cut at run time, each
 *  placed as its build ends (`ended`); `gate` is told when the passes an image was drawn without land. */
export function createDistanceFieldScene(
  device: GPUDevice,
  fields: readonly MeshField[],
  gate: LandingGate,
  runtime?: RuntimeField,
  ended?: EndedFields,
  /** Whether the scene is a reference's, its field's pages given in order (`globalPipelinesOf`). */
  ordered = false,
) {
  // The device's, made ahead where the session will need them (`startDistanceFieldPrograms`).
  const pipelines = globalPipelinesOf(device, ordered)
  const { scene: sceneLayout } = pipelines.layouts
  const meshes = createMeshFieldScene(device, fields, sceneLayout, runtime, ended, ordered)
  const field = createGlobalField(device, pipelines)
  const none = createNoGlobalField(device)
  let occlusionDistance = DEFAULT_OCCLUSION_DISTANCE
  return {
    /** The meshes' fields the scene was made with. */
    meshes,
    field,
    /** Brings the fields level with the frame and encodes their passes on `encoder`: whether the
     *  global field was composited whole (`globalField.ts`). */
    update(encoder: GPUCommandEncoder, frame: DistanceFieldFrame, settings: WorldFieldSettings) {
      if (!pipelines.swapped(gate)) {
        meshes.ask(frame.roots, frame.epoch)
        return false
      }
      const state = meshes.update(encoder, frame, settings)
      return field.update(encoder, state, { ...frame, occlusionDistance }, settings)
    },
    /** The farthest an occlusion cone reaches, centimetres: the sky light's occlusion distance, which
     *  its consumer sets before the frame's update. */
    get occlusionDistance() {
      return occlusionDistance
    },
    set occlusionDistance(distance: number) {
      occlusionDistance = distance
    },
    /** Whether copies of a mesh that took a mip still wait to be composited again: a view at rest draws till none does. None while the
     *  passes compile, which no image advances: their landing tells the gate. */
    get refining() {
      return pipelines.ready && (meshes.refining || field.refining)
    },
    /** The fields and the world's begun again at the next update (`restartLight`). */
    restart() {
      meshes.restart()
      field.restart()
    },
    /** After `queue.submit` of the frame's encoder. */
    submitted: () => meshes.submitted(),
    /** The layout entries of the reads' bindings from `first`. */
    readLayoutEntries: globalReadLayoutEntries,
    /** The bind group entries of the reads from `first`; they change with `readGeneration`. */
    readEntries: (first: number) => field.readEntries(first, none),
    get readGeneration() {
      return field.generation
    },
    dispose() {
      field.dispose()
      meshes.dispose()
      none.destroy()
    },
  }
}

export type DistanceFieldScene = ReturnType<typeof createDistanceFieldScene>
