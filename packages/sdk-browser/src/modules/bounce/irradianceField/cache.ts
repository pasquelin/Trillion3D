import type { BounceShape } from '../../../../../sdk-core/src/bounce/contracts.ts'
import type {
  IrradianceFieldSettings,
  ScreenProbeSettings,
} from '../../../../../sdk-core/src/bounce/screenProbeOptions.ts'
import { lightAtlasFormat, type LightAtlasFormat } from '../../../gpu/core/lightAtlasFormat.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import type { WebgpuBounceState } from '../../../frame/backend/state/bounce.ts'
import { indirectSourceOf } from '../../../lighting/bounce/screen/cast.ts'
import { waterFrontOf } from '../../water/engine.ts'
import {
  retireFieldPixels,
  retireIrradianceField,
  type IrradianceFieldHold,
} from '../../../lighting/bounce/irradianceFieldHold.ts'
import { createMarkSurface, type MarkSurface } from '../../../lighting/bounce/pool/marks.ts'
import { encodeHeldProbes, idleExpired, startHeldProbes, type ProbeFrame } from '../probes/hold.ts'
import { screenProbeSettingsOf } from '../../../lighting/bounce/screen/settingsOf.ts'
import { encodeFieldOcclusion } from '../screen/frame.ts'
import {
  writeIndirectWords,
  type IndirectSource,
} from '../../../lighting/bounce/screen/indirectWords.ts'
import { createFieldMaps } from './maps.ts'
import { createProbeOffsets } from './offsets.ts'
import { NORMALS_VIEW, createFieldPixels } from './pixels.ts'
import { irradianceFieldCacheSettings, irradianceFieldShape } from './shape.ts'

const newHold = (): IrradianceFieldHold => ({
  probes: undefined,
  maps: undefined,
  offsets: undefined,
  pixels: undefined,
  key: undefined,
  idle: 0,
  followed: undefined,
  shape: undefined,
  shapeKey: undefined,
  light: undefined,
  settings: undefined,
  surface: createMarkSurface(),
})

/** The hold, made where there is none. */
const fieldHold = (bounce: WebgpuBounceState) => (bounce.irradianceField ??= newHold())

/** Whether the image gathers its indirect light by the irradiance field (`finalGatherMethod`) and the screen probes' level lights anything. */
const irradianceFieldWanted = (settings: ScreenProbeSettings) =>
  settings.finalGather === 'irradianceField' && settings.enabled

/** The shape's key: what the levels and the pool are made of, which the probes cannot follow without being made again. */
const keyOf = (shape: BounceShape, field: IrradianceFieldSettings, light: LightAtlasFormat) =>
  [
    shape.cascadeLevels,
    shape.cascadeSize,
    shape.cascadeHalfExtentMetres,
    shape.cascadeBase,
    shape.probePool,
    field.irradianceResolution,
    field.occlusionResolution,
    field.adaptivePlacement,
    field.probeOffsetMode,
    light,
  ].join(':')

/** The shape, its key and the settings of the cache for these screen probes' settings, made again only when that object moved. */
function followSettings(
  hold: IrradianceFieldHold,
  screen: ScreenProbeSettings,
  features: { has(name: string): boolean },
) {
  if (hold.settings && hold.followed === screen) return
  hold.followed = screen
  const shape = irradianceFieldShape(screen.irradianceField)
  hold.shape = shape
  hold.light = lightAtlasFormat(screen.cache.light, features)
  hold.shapeKey = keyOf(shape, screen.irradianceField, hold.light)
  hold.settings = irradianceFieldCacheSettings(screen)
}

/** The view's sky light leaking, which the cache's rays cast through the scene's triangles add (`ReflectionSettings.skylightLeakColor`, the reflections' reading of it): written in the cache's own settings. */
function followLeak(rt: WebgpuPagesRuntime, hold: IrradianceFieldHold) {
  const color = rt.gpu.reflection?.settings(rt.context, waterFrontOf(rt)).skylightLeakColor
  const leak = hold.settings!.cache.skylightLeak
  for (let channel = 0; channel < 3; channel++) leak[channel] = color?.[channel] ?? 0
}

/** The probes of the shape `key` made, off the frame: the levels first centred on the origin, then following the eye. */
function start(rt: WebgpuPagesRuntime, device: GPUDevice, hold: IrradianceFieldHold, key: string) {
  const maps = createFieldMaps(
    device,
    hold.settings!.irradianceField,
    hold.shape!.probePool,
    hold.light!,
  )
  const mode = hold.settings!.irradianceField.probeOffsetMode
  const offsets =
    mode === 'none'
      ? undefined
      : createProbeOffsets(device, mode, (error) =>
          rt.diag.diagnosticFailure('irradiance-field-offsets-unavailable', error),
        )
  startHeldProbes(
    rt,
    device,
    hold,
    key,
    {
      surfaceMarks: true,
      afterUpdate: maps.after,
      beforeUpdate: offsets?.before,
      adaptive: hold.settings!.irradianceField.adaptivePlacement,
    },
    'irradiance-field-unavailable',
    (probes) => {
      hold.probes = probes
      hold.maps = maps
      hold.offsets = offsets
    },
    () => (maps.dispose(), offsets?.dispose()),
  )
}

/** The field's cache as the image's settings want it: its shape followed and, where it moved, its probes made again, off the frame;
 *  none where the image does not gather by the field, the cache given back after `KEEP_IMAGES` such images. */
function heldField(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const hold = fieldHold(rt.bounce)
  const screen = screenProbeSettingsOf(rt)
  if (!irradianceFieldWanted(screen) || indirectSourceOf(rt) !== 'field') {
    if (idleExpired(hold)) retireIrradianceField(hold, device)
    return undefined
  }
  hold.idle = 0
  followSettings(hold, screen, device.features)
  followLeak(rt, hold)
  const key = hold.shapeKey!
  if (hold.key !== key) {
    retireIrradianceField(hold, device)
    if (rt.lights.buffer) start(rt, device, hold, key)
  }
  return hold
}

/** The field's cache asked of `device` ahead of the image that gathers by it — the session waking for the bounce's code
 *  (`askGatherAhead`) —, encoding nothing: its probes made off the frame as its pass makes them (`heldField`). Whether its making
 *  answered: the probes made, or refused (`settleMaking` forgets a making that failed), or the image gathers by no field. */
export function askIrradianceField(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const hold = heldField(rt, device)
  return !hold || !!hold.probes || (hold.key === hold.shapeKey && !hold.making)
}

/**
 * The probe pass of the irradiance field's cache, beside the world's: its levels follow the eye, the cells the image's pixels mark (`surface`, the pixels' mark of the
 * probes they interpolate) take probes, and the maps of the probes queued are traced after (`flushIrradianceField`), then their irradiance and occlusion are made from them. Made again, off the
 * frame, when the settings changed its shape; given back after `KEEP_IMAGES` images the field was not wanted. A great change of the lighting (`bounce.historyLost`) discards what it holds.
 */
export function encodeIrradianceField(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  frame: ProbeFrame & { surface: MarkSurface | undefined },
) {
  const device = rt.gpu.device
  if (!device) return
  const hold = heldField(rt, device)
  if (!hold?.probes) return
  followSurface(hold.surface, frame.surface)
  if (hold.offsets) hold.offsets.follow(frame.surface, rt.gpu.surfaces?.views()[NORMALS_VIEW])
  encodeHeldProbes(rt, encoder, hold.probes, hold.surface, frame)
}

/** What the pool marks from this image: the image's depth, view and size (the world's surface, `drawnSurface`), none of its screen probes. */
function followSurface(into: MarkSurface, from: MarkSurface | undefined) {
  into.depth = from?.depth
  into.view = from?.view
  into.size[0] = from?.size[0] ?? 0
  into.size[1] = from?.size[1] ?? 0
}

/**
 * THE PIXELS' GATHER, after the field's maps are made (`flushIrradianceField`): the interpolation of the eight probes round each pixel (`createFieldPixels`) at the reduction the settings name,
 * then the one write of the lighting's words (`writeIndirectWords`) from its light. Nothing while the field is not made or the kernels compile: the lighting then takes the sky light's irradiance.
 */
export function encodeFieldPixels(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
) {
  const hold = rt.bounce.irradianceField
  if (!hold?.probes || !hold.maps || !hold.settings || indirectSourceOf(rt) !== 'field') return
  const field = hold.settings.irradianceField
  const { targetSize } = rt.gpu
  let pixels = hold.pixels
  // Made again where the image's size or the reduction moved: compared as numbers, nothing built.
  if (
    !pixels ||
    pixels.width !== targetSize[0] ||
    pixels.height !== targetSize[1] ||
    pixels.reduction !== field.interpolateDownsample
  ) {
    retireFieldPixels(hold, device)
    pixels = hold.pixels = createFieldPixels(device, targetSize, field.interpolateDownsample)
  }
  if (!pixels.encode(rt, encoder, hold.probes, hold.maps, field, rt.run.frame)) return
  // The field's short-range occlusion (`irradianceFieldShortRangeAORadius`), which the lighting then applies to the light; none where the pass searches none.
  const occlusion = encodeFieldOcclusion(rt, encoder)
  const words = FIELD_WORDS
  words.light = pixels.diffuse
  words.rough = pixels.specular
  words.open = occlusion?.view ?? pixels.diffuse
  words.reduction = pixels.reduction
  words.openTexture = !!occlusion
  words.openReduction = occlusion?.reduction ?? 0
  words.openBent = occlusion?.bent ?? false
  words.appliesOcclusion = !!occlusion
  writeIndirectWords(rt, device, encoder, words)
}

/** What the gather hands the lighting's words (`writeIndirectWords`, which reads it at once), written over at each image. */
const FIELD_WORDS: IndirectSource = {
  light: undefined!,
  rough: undefined!,
  open: undefined!,
  reduction: 1,
  alphaAnswers: true,
  openTexture: false,
  openReduction: 0,
  openBent: false,
  exposure: 1,
  appliesOcclusion: false,
}

/** The maps of the probes the field's cache queued this image traced, in a pass of their own, before the irradiance is made from them. */
export function flushIrradianceField(bounce: WebgpuBounceState, encoder: GPUCommandEncoder) {
  bounce.irradianceField?.probes?.cache.flush(encoder)
}
