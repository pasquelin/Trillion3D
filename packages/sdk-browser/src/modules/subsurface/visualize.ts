/**
 * THE SUBSURFACE DEBUG VIEWS over the display image, drawn after the image is composed: the profile map (`subsurface-profiles`, `visualizeWgsl.ts`) with its title and the list of
 * the profiles, and the reading of the pixel under the debug cursor (`subsurfaceDebugPixel`, `debugPixel.ts`) written as a table. Nothing, and the passes given back, while neither is asked.
 */
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import {
  drawScreenPass,
  screenPassPipeline,
  screenPassReady,
} from '../../diagnostic/see/screenPass.ts'
import { createTextOverlay, TEXT_LINE } from '../../diagnostic/see/textOverlay.ts'
import { DEBUG_COLORS, type DebugLines } from '../../diagnostic/see/debugLines.ts'
import { oncePerDevice } from '../../gpu/core/oncePerDevice.ts'
import { viewState } from '../../frame/backend/state/viewState.ts'
import { frameRecord } from '../../frame/frameRecord.ts'
import {
  defaultSkinProfile,
  type SubsurfaceProfile,
} from '../../../../sdk-core/src/lighting/subsurfaceProfile/profile.ts'
import { SUBSURFACE_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { PIXEL_FIELDS } from './debugPixel.ts'
import { subsurfaceDebugSource } from './frame.ts'
import { subsurfacePrograms } from './pipelines.ts'
import { SSS_VISUALIZE_ENTRY, SSS_VISUALIZE_WGSL } from './visualizeWgsl.ts'

const FRAGMENT = 2
const LABEL = `${SUBSURFACE_PASS} visualize`

/** The profile map's programs on a device: its uniform block, the group that binds it — made once,
 *  the block being the device's — and its pipeline. */
export const visualizePrograms = oncePerDevice((device: GPUDevice) => {
  const shown = device.createBindGroupLayout({
    label: LABEL,
    entries: [{ binding: 0, visibility: FRAGMENT, buffer: { type: 'uniform' } }],
  })
  const block = device.createBuffer({
    label: LABEL,
    size: 16,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  return {
    block,
    group: device.createBindGroup({
      layout: shown,
      entries: [{ binding: 0, resource: { buffer: block } }],
    }),
    pipeline: screenPassPipeline(
      device,
      LABEL,
      SSS_VISUALIZE_WGSL,
      SSS_VISUALIZE_ENTRY,
      device.createPipelineLayout({
        bindGroupLayouts: [subsurfacePrograms(device).common, shown],
      }),
    ),
  }
})

/** The map's words (the display's size, padded) and its groups (the pass's common one, then its
 *  block's): written in place at each image the map is shown. */
const mapWords = new Float32Array(4)
const mapGroups = frameRecord<GPUBindGroup[]>([])

/** The default skin, listed first: row 0 of every profile table. */
const DEFAULT_SKIN = defaultSkinProfile()

/** The character a profile's number is written with: the digits, then the letters, any other a question mark. */
const profileChar = (index: number) =>
  index <= 9 ? String(index) : index <= 35 ? String.fromCharCode(55 + index) : '?'

const fixed = (v: number) => v.toFixed(1)
const triple = (c: readonly number[]) => `${fixed(c[0]!)} ${fixed(c[1]!)} ${fixed(c[2]!)}`

/** The line a profile is listed by: its number, its scattering terms, its tint and its implementation. */
const entryString = (index: number, p: SubsurfaceProfile) =>
  ` ${profileChar(index)}. SurfaceAlbedo=${triple(p.surfaceAlbedo)}, MeanFreePathColor=${triple(p.meanFreePathColor)}, ` +
  `MeanFreePathDistance=${fixed(p.meanFreePathDistance)}, WorldUnitScale=${fixed(p.worldUnitScale)}, Tint=${triple(p.tint)}, ` +
  `BoundaryColorBleeding=${triple(p.boundaryColorBleed)}, TransmissionTintColor=${triple(p.transmissionTintColor)}, ` +
  (p.implementation === 'importanceSampling' ? 'AFIS' : 'Separable')

/** The line each profile was last listed by, with its number: made again only where its number moved. */
const listed = new WeakMap<SubsurfaceProfile, { index: number; line: string }>()

/** The line `profile` is listed by as the `index`th (`entryString`), made once while it keeps it. */
function listedLine(index: number, profile: SubsurfaceProfile) {
  let held = listed.get(profile)
  if (held?.index !== index)
    listed.set(profile, (held = { index, line: entryString(index, profile) }))
  return held.line
}

/** Each view's text of the debug views (`viewState`), made by its first image that shows one on the device it is drawn with: given back,
 *  retired with the image that may still name it, once the view shows none, is let go (`PassSlotCode.releaseView`) or the module
 *  stops. */
export const subsurfaceTexts = viewState<{
  readonly text: ReturnType<typeof createTextOverlay>
  readonly device: GPUDevice
}>(({ text, device }) => text.dispose(device))

/** A row's name as the table writes it, padded to its column: made once, read at every image. */
const named = (name: string) => `${name.padEnd(18)}: `
const ROW = {
  coordinate: named('Coordinate'),
  format: named('Format'),
  combined: named('CombinedColor'),
  luminance: named('CombinedLuminance'),
  alpha: named('SceneColor.a'),
  diffuse: named('Diffuse'),
  specular: named('Specular'),
  profile: named('ProfileId'),
  baseColour: named('StoredBaseColor'),
  tint: named('Tint'),
  lerp: `${named('LerpFactor')}${(1).toFixed(4)}`,
  scattered: named('SSSColor (blur)'),
  scatteredLight: named('SSS Diffuse'),
  scatteredSpecular: named('SSS Specular'),
  final: named('Final'),
  rgba: `${named('Format')}RGBA`,
  rgb: `${named('Format')}RGB`,
}

/** What the table holds between two images: no reading. */
const NO_READING: Float32Array = new Float32Array(0)

/** The table being written: the text it goes to, the pixel's reading and the line it is at — one
 *  record, written in place by each image that shows it and let go at a session's close. */
const table = frameRecord({ lines: undefined as unknown as DebugLines, found: NO_READING, line: 0 })

/** `text` on the table's next line. */
function tableLine(text: string, color: number) {
  table.lines.text(text, 50, 50 + table.line++ * TEXT_LINE, color)
}

/** The three figures of the reading from its word `field`. */
const figures = (field: number) => {
  const { found } = table
  return `${found[field]!.toFixed(4)} ${found[field + 1]!.toFixed(4)} ${found[field + 2]!.toFixed(4)}`
}

/** Writes the table of the pixel the debug cursor points at (`found`, at its pixel `x`, `y`), from
 *  the pixel (50, 50): what the kernel found of its lighting and its recombine. Its names are made
 *  once; its figures are the image's text. */
function writePixelTable(
  text: ReturnType<typeof createTextOverlay>,
  found: Float32Array,
  x: number,
  y: number,
  alpha: boolean,
) {
  if (found[PIXEL_FIELDS.isProfile] === 0) return
  table.lines = text.lines
  table.found = found
  table.line = 0
  const at = PIXEL_FIELDS.combined
  const luminance = 0.3 * found[at]! + 0.59 * found[at + 1]! + 0.11 * found[at + 2]!
  const { white, silver, emerald, orange, yellow, green, blue } = DEBUG_COLORS
  tableLine('=== SSS Debug ===', emerald)
  tableLine('', white)
  tableLine(`${ROW.coordinate}${x} ${y}`, orange)
  tableLine(alpha ? ROW.rgba : ROW.rgb, white)
  tableLine(ROW.combined + figures(at), orange)
  tableLine(ROW.luminance + luminance.toFixed(4), orange)
  tableLine(ROW.alpha + found[at + 3]!.toFixed(4), silver)
  tableLine('', white)
  tableLine(ROW.diffuse + figures(PIXEL_FIELDS.diffuse), green)
  tableLine(ROW.specular + figures(PIXEL_FIELDS.specular), yellow)
  tableLine('', white)
  tableLine('=== Recombine ===', emerald)
  tableLine('', white)
  tableLine(ROW.profile + found[PIXEL_FIELDS.profile]!, orange)
  tableLine(ROW.baseColour + figures(PIXEL_FIELDS.baseColour), orange)
  tableLine(ROW.tint + figures(PIXEL_FIELDS.tint), orange)
  tableLine(ROW.lerp, orange)
  tableLine(ROW.scattered + figures(PIXEL_FIELDS.scattered), blue)
  tableLine('', white)
  tableLine(ROW.scatteredLight + figures(PIXEL_FIELDS.scatteredLight), green)
  tableLine(ROW.scatteredSpecular + figures(PIXEL_FIELDS.specular), yellow)
  tableLine(ROW.final + figures(PIXEL_FIELDS.final), white)
  // The table keeps neither the image's reading nor its text past it.
  table.found = NO_READING
  table.lines = undefined as unknown as DebugLines
}

/** Draws the subsurface debug views over the display image of `rt`; a view that shows none gives its text back. */
export function encodeSubsurfaceDebug(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
) {
  const { gpu } = rt
  const source = subsurfaceDebugSource(rt)
  const map = rt.run.diagnostic === 'subsurface-profiles'
  const pixel = source?.pixel?.ready && source.settings.debugPixel ? source.pixel : undefined
  if (!source || !gpu.displayView || (!map && !pixel)) return subsurfaceTexts.release(gpu)
  let held = subsurfaceTexts.get(gpu)
  if (!held)
    subsurfaceTexts.set(gpu, (held = { text: createTextOverlay(device, rt.run.gate), device }))
  const { text } = held
  text.begin(cam)
  if (map) {
    const made = visualizePrograms(device)
    const pipeline = screenPassReady(device, made.pipeline, rt.run.gate)
    if (pipeline) {
      mapWords[0] = gpu.displaySize[0]
      mapWords[1] = gpu.displaySize[1]
      device.queue.writeBuffer(made.block, 0, mapWords)
      mapGroups[0] = source.groups.common
      mapGroups[1] = made.group
      drawScreenPass(encoder, LABEL, pipeline, gpu.displayView, mapGroups)
    }
    const { white } = DEBUG_COLORS
    text.lines.text('Visualize Screen Space Subsurface Scattering', 30, 28 + TEXT_LINE, white)
    text.lines.text(listedLine(0, DEFAULT_SKIN), 30, 28 + 3 * TEXT_LINE, white, 1)
    const { profiles } = source
    for (let at = 0; at < profiles.length; at++)
      text.lines.text(listedLine(at + 1, profiles[at]!), 30, 28 + (4 + at) * TEXT_LINE, white, 1)
  }
  if (pixel) {
    const { found } = pixel
    writePixelTable(text, found, Math.round(found[0]!), Math.round(found[1]!), true)
  }
  text.encode(encoder, gpu.displayView, gpu.displaySize, cam)
}
