import type { ScreenProbeSettings } from '../../../../../sdk-core/src/bounce/screenProbeOptions.ts'
import {
  ledgerAdmitted,
  ledgerRoom,
  type HeldAllocation,
} from '../../../gpu/core/deviceLedger.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { retire } from '../../../gpu/core/frameRetire.ts'
import { gpuAllocator } from '../../../gpu/core/resourceAllocator.ts'
import type { LitListResources } from '../../../lighting/rays/hit/listPasses.ts'
import type { MarkProbes } from '../../../lighting/bounce/pool/marks.ts'
import { createScreenProbeGroups } from './groups.ts'
import type { PassRanks } from './groupParts.ts'
import type { ScreenProbeKernels } from './kernels.ts'
import { createScreenProbeParams } from './params.ts'
import {
  createScreenProbeResources,
  screenProbeBytes,
  youngWordsBytes,
  type ScreenProbeResources,
} from './resources.ts'
import {
  atlasFits,
  SCREEN_PROBE_FORMATS as F,
  geometryOfTile,
  screenProbeGeometry,
  type ScreenProbeGeometry,
} from '../../../lighting/bounce/screen/screenProbeLayout.ts'

/** A view's screen probes: its resources at the size its targets are made at, the bind groups over them, the turn the history
 *  takes and what the last image left. Held on the view's GPU state (`WebgpuGpuState.screenProbes`), counted in its bytes. */
export interface ScreenProbeView {
  /** The settings' key the resources were made for. */
  key: string
  /** The size of the targets they were made at: the largest an image of the view is drawn at. */
  size: readonly [number, number]
  resources: ScreenProbeResources
  /** The probes of each turn's records, for the pool to mark the cells they stand in from (`probesOf`, `frame.ts`): written over at each ask. */
  readonly marks: readonly [MarkProbes, MarkProbes]
  /** The closures a pixel holds that the resources were made for (`SurfaceBuffer.closures`): one, or the view's most where the pixels past the first closure have a history of their own. */
  readonly closures: number
  /** The kernels the groups were made for, and the groups: made again where the kernels changed. */
  kernels?: ScreenProbeKernels
  groups?: ReturnType<typeof createScreenProbeGroups>
  /** The spatial filter's passes the groups were made for: their parity names the gathered texture the conversion reads. */
  passes?: number
  /** The uniforms of the spatial filter's passes, one each: made with the groups, destroyed with them. */
  ranks?: PassRanks
  write: ReturnType<typeof createScreenProbeParams>
  /** The history's parity this image takes, and the images this view has had. */
  turn: 0 | 1
  frame: number
  /** The view-projection the last image's pixels were lit with: the history is read only where it is the one the last lit
   *  image holds. */
  viewProjection: Float64Array
  /** Whether the last image left a history to read. */
  history: boolean
  /** Whether the history has begun: the view cast an image with its inputs ready (`followHistory`); it is not dropped after. */
  begun: boolean
  /** The inverse of the view-projection the last lit image was drawn with, rewritten each image. */
  previousInverse: Float64Array
  /** The geometry of the image drawn in the targets, at the tile they were made with: remade where the drawn size moved. */
  image?: ScreenProbeGeometry
  /** What the lighting reads this image: the history the temporal pass wrote, the young history's filtered words laid over it where it set them aside; none where the image cast no probe. */
  indirect: GPUTextureView | undefined
  /** The same words of every closure, one layer each (the first closure's in layer 0), where the view holds several: what the lighting reads of a closure past the first; none for one. */
  indirectClosures: GPUTextureView | undefined
  /** The short-range global illumination the temporal pass wrote this image, which the lighting adds to the probes' light; none where the level gathers none. */
  shortRangeGi: GPUTextureView | undefined
  /** The same of every closure, one layer each, where the view holds several and the level gathers short-range illumination. */
  shortRangeGiClosures: GPUTextureView | undefined
  /** The hit lighting's lists and radiance (`hitLitStage.ts`), made on the first image that lights the rays' hits where they stand and sized for every ray of the view; none before, and none while the option is off or refused. */
  hitLit?: LitListResources
  /** The young history's filtered words, admitted on their own after the probes (`admitYoungWords`): none while the budget refuses them —
   *  the probes are then drawn without the young history's filter —, and whether that refusal was said. */
  young?: HeldAllocation
  youngSaid?: boolean
  /** Bytes the resources hold, the hit lighting's and the young history's included. */
  readonly bytes: number
  /** Gives the resources back, destroyed once the image that names them is submitted (`retire`). */
  dispose(): void
}

/** What the resources depend on in the settings, once a settings object: exactly what `createScreenProbeResources` and the geometry it is made
 *  at (`geometryOfTile`) read — whether the level casts, the tile, the adaptive probes and their share of the rows, the tracing and gather sides,
 *  the levels of the gather, the irradiance's format, the extra ambient occlusion, the occlusion's reduction,
 *  the integration's, whether its tiles are classified and the occlusion's bent normal —, so that two views of the same shape agree on it. What only the kernels read (the occlusion's pyramid and power) is
 *  in their own key (`shapeKey`) and does not remake the view. */
const keys = new WeakMap<ScreenProbeSettings, string>()
function settingsKeyOf(settings: ScreenProbeSettings) {
  let key = keys.get(settings)
  if (key === undefined)
    keys.set(
      settings,
      (key = [
        settings.downsampleFactor,
        settings.adaptiveProbes,
        settings.values.screenProbeAdaptiveFraction,
        settings.tracingResolution,
        settings.gatherResolution,
        settings.gatherMips,
        settings.irradianceFormat,
        settings.extraAo,
        settings.occlusionDownsample,
        settings.integrateDownsample,
        settings.tileClassification,
        settings.bentNormal,
      ].join('|')),
    )
  return key
}

/** The geometry of an image drawn at `size` in the targets of `view`: the capacity's tile, remade where the size moved. */
export function imageGeometry(
  view: ScreenProbeView,
  size: readonly [number, number],
  settings: ScreenProbeSettings,
) {
  const held = view.image
  if (held && held.width === size[0] && held.height === size[1]) return held
  return (view.image = geometryOfTile(size[0], size[1], view.resources.geometry.tile, settings))
}

/** The probes the records of the turn `turn` of `resources` hold, their counts written at each ask (`probesOf`, `frame.ts`). */
const marksOf = (resources: ScreenProbeResources, turn: 0 | 1): MarkProbes => ({
  info: resources.info[turn],
  counts: resources.counts,
  uniform: 0,
  maxAdaptive: 0,
  tilesX: 0,
  rows: 0,
})

/** A view of probes made for `settings` at `size`: its resources, its parameters' writer and no history. */
function makeView(
  device: GPUDevice,
  size: readonly [number, number],
  settings: ScreenProbeSettings,
  capacity: ScreenProbeGeometry,
  closures: number,
): ScreenProbeView {
  const allocator = gpuAllocator(device, 'Trillion3D screen probes')
  const resources = createScreenProbeResources(allocator, capacity, settings, closures)
  device.queue.writeBuffer(resources.listHead, 0, new Uint32Array([0, 0, 1, 0]))
  const base = allocator.bytes()
  const view: ScreenProbeView = {
    key: settingsKeyOf(settings),
    size,
    resources,
    marks: [marksOf(resources, 0), marksOf(resources, 1)],
    closures,
    write: createScreenProbeParams(device, resources.params),
    turn: 0,
    frame: 0,
    viewProjection: new Float64Array(16),
    history: false,
    begun: false,
    previousInverse: new Float64Array(16),
    indirect: undefined,
    indirectClosures: undefined,
    shortRangeGi: undefined,
    shortRangeGiClosures: undefined,
    get bytes() {
      return base + (view.hitLit?.bytes ?? 0) + (view.young?.bytes ?? 0)
    },
    dispose() {
      retire(device, allocator)
      view.young?.dispose()
      if (view.ranks) retire(device, view.ranks)
      view.hitLit?.dispose()
    },
  }
  return view
}

/**
 * THE VIEW'S SCREEN PROBES at `size`, the size its targets are made at — never the size an image is drawn at in them, which a render
 * scale moves without remaking a thing —: the one it holds while it was made for these settings and this size, else made, the old
 * one given back. Made where the device's budget leaves room (`ledgerAdmitted`, the bytes the old one gives back credited), the tile
 * raised until the atlas fits the device's textures; none where it does not even at the largest tile, and the reason: the pixels then take the sky light's irradiance.
 * `closures` is the closures a pixel holds: past one, the pixels of each closure past the first have a history of their own (`closureTextures`).
 * Answers the view, else why there is none: the one held answered as is, nothing made.
 */
export function ensureScreenProbeView(
  held: ScreenProbeView | undefined,
  device: GPUDevice,
  size: readonly [number, number],
  settings: ScreenProbeSettings,
  closures = 1,
): ScreenProbeView | string {
  if (
    held &&
    held.key === settingsKeyOf(settings) &&
    held.closures === closures &&
    held.size[0] === size[0] &&
    held.size[1] === size[1]
  )
    return held
  const side = device.limits?.maxTextureDimension2D ?? Infinity
  const capacity = screenProbeGeometry(size[0], size[1], settings, side)
  if (!atlasFits(capacity, settings, side)) {
    held?.dispose()
    return `the screen probes' atlas is wider than this device's textures (${side} texels)`
  }
  const { value, why } = ledgerAdmitted(device, {
    held,
    asked: screenProbeBytes(capacity, settings, closures),
    what: 'the screen probes',
    make: () => makeView(device, size, settings, capacity, closures),
  })
  return value ?? why!
}

/** What the budget is told the young history's words are, and why they are refused where it has no room. */
const YOUNG_WHAT = "the screen probes' young history"
const YOUNG_NO_ROOM = `the memory budget leaves no room for ${YOUNG_WHAT}`

/** The young history's words refused, `why`: said once to `diag`, the probes drawn without their filter. */
function refuseYoungWords(
  view: ScreenProbeView,
  diag: Pick<WebgpuPagesRuntime['diag'], 'engineDiagnostic'>,
  why: string,
) {
  if (!view.youngSaid)
    diag.engineDiagnostic(
      'young-history-refused',
      `${why}: the screen probes are drawn without their young history's filter`,
      { kind: 'warning' },
    )
  view.youngSaid = true
  return false
}

/**
 * THE YOUNG HISTORY'S FILTERED WORDS of `view` (16 bytes a pixel of the targets), admitted on their own after the probes (`ledgerAdmitted`):
 * held once granted, laid in place of the stand-in the resources hold, every closure's, the groups made again over them. Refused, the probes
 * are drawn without the young history's filter — the temporal pass sets no pixel aside (`ScreenProbeImage.youngHistory`); the occlusion's own
 * count stays, so near a moving object its history is not cut as before the young history —, the view of the history's frames shows the
 * bounced light meanwhile, the refusal said once to `diag` (`young-history-refused`), and they are asked again at the next image: granted
 * later, they come in with no cut of the history. An image that finds no room for them makes nothing (`ledgerRoom`). Answers whether they
 * are held.
 */
export function admitYoungWords(
  view: ScreenProbeView,
  device: GPUDevice,
  diag: Pick<WebgpuPagesRuntime['diag'], 'engineDiagnostic'>,
) {
  if (view.young) return true
  const asked = youngWordsBytes(view.resources.geometry)
  if (asked > ledgerRoom(device)) return refuseYoungWords(view, diag, YOUNG_NO_ROOM)
  const { width, height } = view.resources.geometry
  const { value, why } = ledgerAdmitted(device, {
    asked,
    what: YOUNG_WHAT,
    make: () => {
      const allocator = gpuAllocator(device, 'Trillion3D screen probes young history')
      return { allocator, words: allocator.texture('young words', [width, height], F.history) }
    },
  })
  if (!value) return refuseYoungWords(view, diag, why!)
  const { allocator, words } = value
  view.young = { bytes: allocator.bytes(), dispose: () => retire(device, allocator) }
  view.resources.youngWords = words
  for (const set of view.resources.closures?.sets ?? []) set.youngWords = words
  view.groups = undefined
  return true
}
