import type { MeshDistanceField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import type { GlobalDistanceFieldSettings } from '../../../../sdk-core/src/contracts/globalDistanceFieldOptions.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { followLanding, type LandingGate } from '../deferred/compileLedger.ts'
import { createGlobalField, type GlobalFieldFrame } from './globalField.ts'
import { globalPipelinesOf } from './globalPipelines.ts'
import { createMeshFieldScene, type MeshFieldFrame } from './meshFieldScene.ts'
import type { RuntimeField } from './objectTracker.ts'
import { createNoGlobalField, globalReadLayoutEntries } from './view.ts'

/**
 * THE DISTANCE FIELDS OF A SCENE, the one object a session holds: the meshes' fields streamed into
 * their atlas and the placements that use them (`meshFieldScene.ts`), the global distance field
 * composited from them around the camera (`globalField.ts`), and the bindings a program that reads
 * the global field takes (`globalReadWgsl.ts`). A frame calls `update` on its encoder before any
 * pass that reads the field, and `submitted` once the encoder is submitted. While the field is off,
 * or the scene has no placement with a field, the bindings answer as a scene with no distance
 * field does. While the global field's passes compile — started ahead, no frame waiting for them
 * (`startDistanceFieldPrograms`) —, an image is drawn without the field, and their landing draws
 * the view again (`followLanding`, `programLanded`): a view that came to rest meanwhile kept an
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
 *  reference world's default for the farthest an occlusion reaches, in centimetres. */
export const DEFAULT_OCCLUSION_DISTANCE = 600

/** The distance fields of the scene whose meshes' fields are `fields`, and those `runtime` gives the meshes it cut at run time; `gate`
 *  is told when the passes an image was drawn without land. */
export function createDistanceFieldScene(
  device: GPUDevice,
  fields: readonly MeshDistanceField[],
  gate: LandingGate,
  runtime?: RuntimeField,
) {
  // The device's, made ahead where the session will need them (`startDistanceFieldPrograms`).
  const pipelines = globalPipelinesOf(device)
  const meshes = createMeshFieldScene(device, fields, pipelines.layouts.scene, runtime)
  const field = createGlobalField(device, pipelines)
  const none = createNoGlobalField(device)
  let occlusionDistance = DEFAULT_OCCLUSION_DISTANCE
  return {
    /** The meshes' fields the scene was made with. */
    meshes,
    field,
    /** Brings the fields level with the frame and encodes their passes on `encoder`: whether the
     *  global field was composited whole (`globalField.ts`). */
    update(
      encoder: GPUCommandEncoder,
      frame: DistanceFieldFrame,
      settings: GlobalDistanceFieldSettings,
    ) {
      if (!pipelines.ready) {
        followLanding(device, pipelines, gate, CAUSE.programLanded)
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
    /** After `queue.submit` of the frame's encoder. */
    submitted() {
      meshes.submitted()
    },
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
