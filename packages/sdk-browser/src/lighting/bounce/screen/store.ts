import type { LightingDataFormatOptions } from '../../../../../sdk-core/src/contracts/lightingDataFormatOptions.ts'
import type {
  ScreenProbeOptions,
  ScreenProbeSettings,
} from '../../../../../sdk-core/src/bounce/screenProbeOptions.ts'
import type { ScreenProbeFrameMetrics } from '../../../../../sdk-core/src/contracts/shadowMetrics.ts'
import type { LightAtlasFormat } from '../../../gpu/core/lightAtlasFormat.ts'
import type { HeldAllocation } from '../../../gpu/core/deviceLedger.ts'
import type {
  FieldOcclusion,
  ScreenProbeInputs,
  ScreenProbeKernelStore,
} from '../../../modules/bounce/engine.ts'
import { newMeshStageState, type MeshStageState } from './meshStage.ts'
import { createStandIns, type NoCache } from './standIns.ts'
import { createSettingsReader, type ScreenProbeSettingsReader } from './settingsReader.ts'

/** What the kernels a store asked of a device answer to: their landing after an image was drawn
 *  without them, and the device's refusal (`createScreenProbeStore`). */
export interface ScreenProbeHearers {
  landed(): void
  refused(why: string): void
}

/** The state the screen probes keep for a device, which every image makes whatever the bounce does
 *  (`storeOf.ts`): the settings' watch, what the last image counted, the meshes' grid the
 *  reflections' meshes share, and the stand-ins the probes' kernels and the translucency's own cache
 *  bind where what they read does not exist. The probes' kernels are the bounce's code's, made at its
 *  first ask (`kernels`), none before. */
export interface ScreenProbeStore {
  /** Why the probes could not be made, when they could not. */
  reason: string | null
  /** Whether an image was drawn without the probes since kernels were last asked, because they were compiling (`placeScreenProbes`):
   *  their landing then tells the store's hearer (`createScreenProbeStore`'s `landed`), so that a view at rest draws its real image. */
  drawnWithout: boolean
  /** What the last image counted (`BounceFrameMetrics.screen`), none while none was drawn. */
  metrics: ScreenProbeFrameMetrics | undefined
  /** The settings `options` hold, read again at each image and resolved only where a value moved. */
  read(options: ScreenProbeOptions & LightingDataFormatOptions): ScreenProbeSettings
  /** What the kernels the store asks answer to (`ScreenProbeHearers`). */
  readonly hearers: ScreenProbeHearers
  /** The probes' kernels the bounce's code keeps for the store (`screenProbeKernelsOf`), made at
   *  its first ask, none before. */
  kernels: ScreenProbeKernelStore | undefined
  /** What the meshes' stage keeps between two images (the grid's resources and its group). */
  meshes: MeshStageState
  /** The irradiance field's short-range occlusion, its parameters and its texture, once an image searched it (`encodeFieldOcclusion`). */
  fieldOcclusion: FieldOcclusion | undefined
  /** What the groups name of the image being cast, written over at each image (`inputsOf`, `frame.ts`): none before the first. */
  inputs: ScreenProbeInputs | undefined
  /** What the kernels bind for the surfaces' vectors where the image drew none: a texel of zero. */
  noVectors(device: GPUDevice): GPUTextureView
  /** What the kernels bind for the radiance cache where there is none: texels of zero. */
  noCache(device: GPUDevice, light: LightAtlasFormat): NoCache
  /** What the kernels bind for the poses of the cut where the image holds none: a texel of zero. */
  noPoses(device: GPUDevice): GPUTextureView
  /** What the bounce's stop gives back of the store, which the lighting keeps (`releaseBounce`): the
   *  meshes' grid the probes culled the meshes to — but where a reflections' meshes' stage culls
   *  through it too (`keepGrid`, `reflectionMeshesOf`): the grid then stays the store's, the one
   *  owner, for the reflections, given back by a later stop that finds none culling, by the
   *  reflections' stop (`releaseGrid`) or by the store's disposal — and the stand-ins, let go and made anew by the next image that asks them, and what
   *  the groups named of the last image cast (`inputs`). Answers what was let go as one part — its
   *  bytes and what destroys it —, for the stop to retire whole with the image that may still name
   *  it (`retireDisposable`); none where nothing was made. */
  release(keepGrid: boolean): HeldAllocation | undefined
  /** The meshes' grid alone given back, the stage's state made anew: what the reflections' stop
   *  gives back of a grid they culled through once the bounce is off (`releaseReflections`), the
   *  lender gone. Answers it, a part to retire whole (`retireDisposable`), none where none was culled. */
  releaseGrid(): HeldAllocation | undefined
  dispose(): void
}

/** A store with no kernel and no settings read. `landed` is told when kernels it asked off the frame land on the device that owns it
 *  after an image was drawn without them (`drawnWithout`): what that image showed was the sky light's stand-in, and nothing else moves
 *  for it, so the hearer moves a revision and a view at rest draws again (`storeOf.ts`, `screenProbeStoreOf`). `refused` is told why
 *  the first time a device that owns it refuses kernels it asked: the hearer says it (`screen-probes-refused`). `read` is the reader of
 *  the settings the store reads through: the view's own (`screenProbeSettingsReaderOf`), else one of its own. */
export function createScreenProbeStore(
  landed: () => void = () => {},
  refused: (why: string) => void = () => {},
  read: ScreenProbeSettingsReader = createSettingsReader(),
): ScreenProbeStore {
  const stands = createStandIns()
  const store: ScreenProbeStore = {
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
      const stood = stands.detach()
      if (!grid || !stood) return grid ?? stood
      return {
        bytes: grid.bytes + stood.bytes,
        dispose() {
          grid.dispose()
          stood.dispose()
        },
      }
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
