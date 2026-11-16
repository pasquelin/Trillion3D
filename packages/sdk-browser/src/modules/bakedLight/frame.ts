import { resolveSettingsInto } from '../../../../sdk-core/src/contracts/settingRules.ts'
import {
  VOLUMETRIC_LIGHTMAP_RULES,
  type VolumetricLightmapValues,
} from '../../../../sdk-core/src/contracts/volumetricLightmapOptions.ts'
import type { VolumetricLightmapData } from '../../../../sdk-core/src/lighting/volumetricLightmapFile.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { ledgerTentative } from '../../gpu/core/deviceLedger.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { followAtlasModule } from '../../frame/slots/moduleFollow.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import {
  createVolumetricLightmapGpu,
  type CellStreaming,
  type VolumetricLightmapGpu,
} from './gpu.ts'
import type { VolumetricLightmapReader } from './fileLoad.ts'
import { disposeVolumetricLightmapVisualize } from './visualizeState.ts'
import { ProgramSet } from '../../lighting/deferred/programSet.ts'
import { compiledOrSwapped } from '../../lighting/deferred/compileLedger.ts'
import type { PreparedPipeline } from '../../lighting/deferred/fullscreen.ts'
import { shadowsCode } from '../shadows/engine.ts'
import { bakedLightRuns } from './world/gate.ts'

/**
 * THE VOLUMETRIC LIGHTMAP IN THE FRAME. A session whose cache carries one (`EngineContext.volumetricLightmapData`)
 * has its textures made at the first image that asks for them (`volumetricLightmapOf`), once, and freed
 * with the runtime (`disposeVolumetricLightmap`). A session whose cache carries none allocates nothing.
 * A lightmap the device refuses — past its 3D limit, or its budget — is diagnosed once and left out: the
 * passes that would read it read none. While the baked light module is off (`bakedLightRuns`) none is
 * read, made nor held: its stop gives everything back (`followBakedLight`), and the first image that
 * asks once it runs again reads the file anew (`EngineContext.volumetricLightmapFile`).
 */

/** What the runtime keeps of the lightmap: its GPU resources, none where they could not be made, and
 *  the programs no image reads it without (`lightmapProgramsReady`). */
export interface VolumetricLightmapFrameState {
  gpu?: VolumetricLightmapGpu
  programs?: ProgramSet
  /** Whether `programs` holds the capsule shadows' light directions, the shadows' code's: the set is
   *  made again once that code arrived or left. */
  capsule?: boolean
}

type Rt = WebgpuPagesRuntime

/** The settings of each runtime, resolved once for a frame (`run.frame`). */
const resolved = new WeakMap<object, { frame: number; settings: VolumetricLightmapValues }>()

/** The lightmap's settings as `rt`'s frame reads them, resolved once for it. */
function settingsOf(rt: Rt) {
  let held = resolved.get(rt)
  if (!held) resolved.set(rt, (held = { frame: -1, settings: {} as VolumetricLightmapValues }))
  if (held.frame !== rt.run.frame) {
    resolveSettingsInto(VOLUMETRIC_LIGHTMAP_RULES, rt.context, held.settings)
    held.frame = rt.run.frame
  }
  return held.settings
}

/**
 * The file asked again once the baked light module runs after a stop (or after a session opened while it was off), the
 * session holding no lightmap (`EngineContext.volumetricLightmapRead`, asked once until the next stop): on landing, the
 * lightmap read is the context's and a held image is drawn again to carry it; a read that fails is told and asked no more
 * until the module stops again. A read the stop let go meanwhile lands into nothing. Answers no lightmap: the image asking
 * is drawn without one, as a scene baked with none.
 */
function askVolumetricLightmap(rt: Rt, read: VolumetricLightmapReader) {
  const { context } = rt
  const reading: Promise<void> = (context.volumetricLightmapRead ??= read().then(
    (lightmap) => {
      if (context.volumetricLightmapRead !== reading || !lightmap) return
      context.volumetricLightmapData = lightmap.data
      context.readVolumetricLightmapCell = lightmap.readCell
      if (!rt.signal.aborted) rt.run.gate.resourcesChanged(CAUSE.volumetricLightmap)
    },
    (error: unknown) => {
      if (context.volumetricLightmapRead === reading)
        rt.diag.diagnosticFailure('volumetric-lightmap-load-failed', error)
    },
  ))
  return undefined
}

/** The lightmap's resources made on `device` for `data`, its finest bricks streamed where the session reads its cells; a
 *  refusal of the device diagnosed once and left out. */
function makeLightmap(
  rt: Rt,
  device: GPUDevice,
  data: VolumetricLightmapData,
  settings: VolumetricLightmapValues,
) {
  const held: VolumetricLightmapFrameState = (rt.volumetricLightmap = {})
  try {
    const read = rt.context.readVolumetricLightmapCell
    const streaming: CellStreaming | undefined = read && {
      read,
      memoryMb: settings.volumetricLightmapBrickMemory,
      report: (code: string, detail?: unknown) => rt.diag.diagnosticFailure(code, detail),
    }
    held.gpu = ledgerTentative(device, () => createVolumetricLightmapGpu(device, data, streaming))
  } catch (error) {
    rt.diag.diagnosticFailure('volumetric-lightmap-refused', error)
  }
  return held
}

/**
 * Whether the programs that read the lightmap — the lighting's gather of its light (`volumetricLightPass.ts`) and the
 * capsule shadows' light directions over it, while the shadows' code is held (`shadowsCode`) — are compiled: one set (`ProgramSet`), asked while the session has not shown
 * its first image — that image waits for them, as it always did —, started after it, no frame held, their landing
 * drawing the view again once (`compiledOrSwapped`). A lighting not made yet reads none.
 */
function lightmapProgramsReady(rt: Rt, device: GPUDevice, held: VolumetricLightmapFrameState) {
  const deferred = rt.gpu.deferred
  if (!deferred) return false
  const shadows = shadowsCode()
  if (!held.programs || held.capsule !== !!shadows) {
    const programs: PreparedPipeline<unknown>[] = [deferred.volumetricLightProgram()]
    if (shadows) programs.push(shadows.capsulePrograms(device).directions(true))
    held.programs = new ProgramSet('volumetric lightmap', programs)
    held.capsule = !!shadows
  }
  return compiledOrSwapped(device, held.programs, rt.run.gate, CAUSE.volumetricLightmap)
}

/** The lightmap on the GPU where the baked light module runs, the session has one, the `volumetricLightmap` setting is on,
 *  the device made its textures and the programs that read it are compiled (`lightmapProgramsReady`); none otherwise. A
 *  session that holds none while the module runs again asks its file. */
export function volumetricLightmapOf(rt: Rt, device: GPUDevice) {
  const { context } = rt
  if (!bakedLightRuns(context)) return undefined
  const data = context.volumetricLightmapData
  const file = context.volumetricLightmapFile
  if (!data && !file) return undefined
  const settings = settingsOf(rt)
  if (!settings.volumetricLightmap) return undefined
  if (!data) return askVolumetricLightmap(rt, file!)
  const held = rt.volumetricLightmap ?? makeLightmap(rt, device, data, settings)
  if (!held.gpu || !lightmapProgramsReady(rt, device, held)) return undefined
  // The cells of the finest bricks within reach of the view, loaded as it moves.
  held.gpu.update(rt.run.gate.cam.eye, settings.volumetricLightmapLoadingRange)
  return held.gpu
}

/** Frees the lightmap of `rt`. */
export function disposeVolumetricLightmap(rt: Pick<Rt, 'volumetricLightmap'>) {
  rt.volumetricLightmap?.gpu?.dispose()
  rt.volumetricLightmap = undefined
}

/** The baked light module stopped: the lightmap read let go — the reader forgotten, a read under way aborted, the layers
 *  dropped with the context's record —, its textures, view block and streamer retired with the lighting's gather target
 *  and the samples' spheres' block, destroyed at once by the follow (`followAtlasModule`). Whether the session made any
 *  of it: a lightmap read and never made — the setting off — changed no image. */
function stopBakedLight(rt: Rt) {
  const { context, gpu } = rt
  const held = !!rt.volumetricLightmap
  context.volumetricLightmapFile?.forget()
  context.volumetricLightmapRead = undefined
  context.volumetricLightmapData = undefined
  context.readVolumetricLightmapCell = undefined
  const made = rt.volumetricLightmap?.gpu
  rt.volumetricLightmap = undefined
  const { device } = gpu
  if (!device || !held) return held
  if (made) retire(device, { destroy: made.dispose })
  gpu.deferred?.releaseVolumetricLight()
  disposeVolumetricLightmapVisualize(rt, device)
  return held
}

/**
 * The baked light module turned, or the session opened under its word (`Engine.followBakedLight`): the session follows
 * it (`bakedLightRuns`). Off, what it holds of the lightmap given back (`stopBakedLight`) — every reader of it answering
 * black, the image a scene baked with none draws —, its views drawn again once where it held some; on, its views drawn
 * again once — where the scene baked one and the setting reads it —, the next image that reads the lightmap asking its
 * file anew and making it as a session's first does. Whether its image may change: the module's life asks one then.
 */
export const followBakedLight = (rt: Rt) =>
  followAtlasModule(
    rt,
    bakedLightRuns(rt.context),
    // The start changes the image only where the scene baked a lightmap the setting lets it read.
    () => !!rt.context.volumetricLightmapFile && settingsOf(rt).volumetricLightmap,
    () => stopBakedLight(rt),
  )
