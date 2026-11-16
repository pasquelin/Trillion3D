import type { LightingDataFormatOptions } from '../../../../../sdk-core/src/contracts/lightingDataFormatOptions.ts'
import type {
  ViewProbeOptions,
  ViewProbeSettings,
} from '../../../../../sdk-core/src/bounce/viewProbeOptions.ts'
import type { ViewProbeFrameMetrics } from '../../../../../sdk-core/src/contracts/shadowMetrics.ts'
import type { LightAtlasFormat } from '../../../gpu/core/lightAtlasFormat.ts'
import type { HeldAllocation } from '../../../gpu/core/deviceLedger.ts'
import type {
  FieldOcclusion,
  ViewProbeInputs,
  ViewProbeKernelStore,
} from '../../../modules/bounce/engine.ts'
import { newMeshStageState, type MeshStageState } from './meshStage.ts'
import { createStandIns, type NoCache } from './standIns.ts'
import { createSettingsReader, type ViewProbeSettingsReader } from './settingsReader.ts'

/** What the kernels a store asked of a device answer to: their landing after an image was drawn
 *  without them, and the device's refusal (`createViewProbeStore`). */
export interface ViewProbeHearers {
  landed(): void
  refused(why: string): void
}

/** The state the view probes keep for a device, which every image makes whatever the bounce does
 *  (`storeOf.ts`): the settings' watch, what the last image counted, the meshes' grid the
 *  reflections' meshes share, and the stand-ins the probes' kernels and the translucency's own cache
 *  bind where what they read does not exist. The probes' kernels are the bounce's code's, made at its
 *  first ask (`kernels`), none before. */
export interface ViewProbeStore {
  /** Why the probes could not be made, when they could not. */
  reason: string | null
  /** Whether an image was drawn without the probes since kernels were last asked, because they were compiling (`placeViewProbes`):
   *  their landing then tells the store's hearer (`createViewProbeStore`'s `landed`), so that a view at rest draws its real image. */
  drawnWithout: boolean
  /** What the last image counted (`BounceFrameMetrics.screen`), none while none was drawn. */
  metrics: ViewProbeFrameMetrics | undefined
  /** The settings `options` hold, read again at each image and resolved only where a value moved. */
  read(options: ViewProbeOptions & LightingDataFormatOptions): ViewProbeSettings
  /** What the kernels the store asks answer to (`ViewProbeHearers`). */
  readonly hearers: ViewProbeHearers
  /** The probes' kernels the bounce's code keeps for the store (`viewProbeKernelsOf`), made at
   *  its first ask, none before. */
  kernels: ViewProbeKernelStore | undefined
  /** What the meshes' stage keeps between two images (the grid's resources and its group). */
  meshes: MeshStageState
  /** The diffuse grid's near occlusion, its parameters and its texture, once an image searched it (`encodeFieldOcclusion`). */
  fieldOcclusion: FieldOcclusion | undefined
  /** What the groups name of the image being cast, written over at each image (`inputsOf`, `frame.ts`): none before the first. */
  inputs: ViewProbeInputs | undefined
  /** What the kernels bind for the surfaces' vectors where the image drew none: a texel of zero. */
  noVectors(device: GPUDevice): GPUTextureView
  /** What the kernels bind for the probe cache where there is none: texels of zero. */
  noCache(device: GPUDevice, light: LightAtlasFormat): NoCache
  /** What the kernels bind for the poses of the cut where the image holds none: a texel of zero. */
  noPoses(device: GPUDevice): GPUTextureView
  /** What the bounce's stop gives back of the store, which the lighting keeps (`releaseBounce`): the
   *  meshes' grid the probes culled the meshes to — but where a reflections' meshes' stage culls
   *  through it too (`keepGrid`, `reflectionMeshesOf`): the grid then stays the store's, the one
   *  owner, for the reflections, given back by a later stop that finds none culling, by the
   *  reflections' stop (`releaseGrid`) or by the store's disposal — and the stand-ins, let go and made anew by the next image that asks them, and what
   *  the groups named of the last image cast (`inputs`). The grid retires its own buffers and textures,
   *  each with its bytes (`viewResources`); answers the stand-ins as one part — their bytes and what
   *  destroys them —, for the stop to retire whole with the image that may still name them
   *  (`retireDisposable`); none where none was made. */
  release(keepGrid: boolean): HeldAllocation | undefined
  /** The meshes' grid alone given back, the stage's state made anew: what the reflections' stop
   *  gives back of a grid they culled through once the bounce is off (`releaseReflections`), the
   *  lender gone. Answers it, its dispose retiring each of its buffers and textures with its own bytes
   *  (`viewResources`), none where none was culled. */
  releaseGrid(): HeldAllocation | undefined
  dispose(): void
}

/** A store with no kernel and no settings read. `landed` is told when kernels it asked off the frame land on the device that owns it
 *  after an image was drawn without them (`drawnWithout`): what that image showed was the sky light's stand-in, and nothing else moves
 *  for it, so the hearer moves a revision and a view at rest draws again (`storeOf.ts`, `viewProbeStoreOf`). `refused` is told why
 *  the first time a device that owns it refuses kernels it asked: the hearer says it (`view-probes-refused`). `read` is the reader of
 *  the settings the store reads through: the view's own (`viewProbeSettingsReaderOf`), else one of its own. */
export function createViewProbeStore(
  landed: () => void = () => {},
  refused: (why: string) => void = () => {},
  read: ViewProbeSettingsReader = createSettingsReader(),
): ViewProbeStore {
  const stands = createStandIns()
  const store: ViewProbeStore = {
    reason: null,
    drawnWithout: false,
    metrics: undefined,
    inputs: undefined,
    read,
    hearers: { landed, refused },
    kernels: undefined,
    meshes: newMeshStageState(),
    fieldOcclusion: undefined,
    noVectors: stands.vectors,
    noCache: stands.cache,
    noPoses: stands.poses,
    release(keepGrid) {
      const kept = store.meshes.grid
      const grid = keepGrid ? undefined : store.releaseGrid()
      if (keepGrid) {
        store.meshes = newMeshStageState()
        store.meshes.grid = kept
      }
      store.inputs = undefined
      grid?.dispose()
      return stands.detach()
    },
    releaseGrid() {
      const grid = store.meshes.grid.view
      store.meshes = newMeshStageState()
      return grid
    },
    dispose() {
      store.fieldOcclusion?.dispose()
      store.fieldOcclusion = undefined
      store.kernels?.dispose()
      store.release(false)?.dispose()
    },
  }
  return store
}
