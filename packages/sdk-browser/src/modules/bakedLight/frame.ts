import {
  contextReader,
  resolveSettingsInto,
} from '../../../../sdk-core/src/contracts/settingRules.ts'
import {
  VOLUMETRIC_LIGHTMAP_RULES,
  type VolumetricLightmapValues,
} from '../../../../sdk-core/src/contracts/volumetricLightmapOptions.ts'
import type { VolumetricLightmapData } from '../../../../sdk-core/src/lighting/volumetricLightmapFile.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { ledgerTentative } from '../../gpu/core/deviceLedger.ts'
import { retireDisposable } from '../../gpu/core/frameRetire.ts'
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
}

type Rt = WebgpuPagesRuntime

/** What each runtime's frame (`run.frame`) resolved once: the settings, and the lightmap its passes read
 *  (`volumetricLightmapOf`), forgotten by a stop or a close (`forgetLightmapRead`). */
interface Resolved {
  frame: number
  settings: VolumetricLightmapValues
  readFrame: number
  lightmap: VolumetricLightmapGpu | undefined
}
const resolved = new WeakMap<object, Resolved>()

/** `rt`'s record of what its frame resolved, made at its first ask. */
function resolvedOf(rt: Rt) {
  let record = resolved.get(rt)
  if (!record)
    resolved.set(
      rt,
      (record = {
        frame: -1,
        settings: {} as VolumetricLightmapValues,
        readFrame: -1,
        lightmap: undefined,
      }),
    )
  return record
}

/** The lightmap `rt`'s frame read let go (a stop, a close): read anew at the next ask, and its
 *  resources and data no longer held by the record. */
function forgetLightmapRead(rt: Rt) {
  const record = resolved.get(rt)
  if (!record) return
  record.readFrame = -1
  record.lightmap = undefined
}

/** One setting read as written now, outside any frame: never the frame's reading (`settingsOf`). */
const readNow = contextReader(VOLUMETRIC_LIGHTMAP_RULES)

/** The lightmap's settings as `rt`'s frame reads them, resolved once for it. */
function settingsOf(rt: Rt) {
  const held = resolvedOf(rt)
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
 * Whether the program that reads the lightmap — the lighting's gather of its light (`volumetricLightPass.ts`) — is
 * compiled: one set (`ProgramSet`), asked while the session has not shown its first image — that image waits for it, as
 * it always did —, started after it, no frame held, its landing drawing the view again once (`compiledOrSwapped`). A
 * lighting not made yet reads none. The capsule shadows' light directions over the lightmap are the shadows' own,
 * asked by their passes (`../shadows/capsuleShadows/frame.ts`): the lightmap never waits for another module's program.
 */
function lightmapProgramsReady(rt: Rt, device: GPUDevice, held: VolumetricLightmapFrameState) {
  const deferred = rt.gpu.deferred
  if (!deferred) return false
  held.programs ??= new ProgramSet('volumetric lightmap', [deferred.volumetricLightProgram()])
  return compiledOrSwapped(device, held.programs, rt.run.gate, CAUSE.volumetricLightmap)
}

/** The lightmap on the GPU where the baked light module runs, the session has one, the `volumetricLightmap` setting is on,
 *  the device made its textures and the programs that read it are compiled (`lightmapProgramsReady`); none otherwise. A
 *  session that holds none while the module runs again asks its file. Resolved once a frame (`run.frame`) for every pass
 *  that reads it — the lighting's gather, the capsule shadows, the fog's static term, the strands' static light —, read
 *  anew after a stop or a close (`forgetLightmapRead`). */
export function volumetricLightmapOf(rt: Rt, device: GPUDevice) {
  const record = resolvedOf(rt)
  if (record.readFrame !== rt.run.frame) {
    record.lightmap = lightmapNow(rt, device)
    record.readFrame = rt.run.frame
  }
  return record.lightmap
}

/** The lightmap `volumetricLightmapOf` answers, resolved now: the gate, the programs, the cells near the eye loaded. */
function lightmapNow(rt: Rt, device: GPUDevice) {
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
export function disposeVolumetricLightmap(rt: Rt) {
  rt.volumetricLightmap?.gpu?.dispose()
  rt.volumetricLightmap = undefined
  forgetLightmapRead(rt)
}

/** The baked light module stopped: the lightmap read let go — the reader forgotten, a read under way aborted, the layers
 *  dropped with the context's record —, its textures, view block and streamer retired with the lighting's gather target
 *  and the samples' spheres' block, destroyed at once by the follow (`followAtlasModule`), at once where the device is
 *  gone. Whether the session made any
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
  forgetLightmapRead(rt)
  // A device lost meanwhile names nothing any more: what was made goes at once, its cells' reads
  // under way aborted with it, and the spheres' block too.
  const { device } = gpu
  retireDisposable(device, made)
  disposeVolumetricLightmapVisualize(rt, device)
  if (held) gpu.deferred?.releaseVolumetricLight()
  return held
}

/**
 * The baked light module turned, or the session opened under its word (`Engine.followModule('bakedLight')`): the session follows
 * it (`bakedLightRuns`). Off, what it holds of the lightmap given back (`stopBakedLight`) — every reader of it answering
 * black, the image a scene baked with none draws —, its views drawn again once where it held some; on, its views drawn
 * again once — where the scene baked one and the setting reads it —, the next image that reads the lightmap asking its
 * file anew and making it as a session's first does. Whether its image may change: the module's life asks one then.
 */
export const followBakedLight = (rt: Rt) =>
  followAtlasModule(
    rt,
    bakedLightRuns(rt.context),
    // The start changes the image only where the scene baked a lightmap the setting lets it read:
    // the setting as written now, which the last image's reading may not hold yet.
    () => !!rt.context.volumetricLightmapFile && readNow(rt, 'volumetricLightmap'),
    () => stopBakedLight(rt),
  )
