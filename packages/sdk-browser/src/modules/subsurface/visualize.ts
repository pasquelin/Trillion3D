/**
 * THE SUBSURFACE DEBUG VIEWS over the display image, drawn after the image is composed: the profile map (`subsurface-profiles`, `visualizeWgsl.ts`) with its title and the list of
 * the profiles, and the reading of the pixel under the debug cursor (`subsurfaceDebugPixel`, `debugPixel.ts`) written as a table. Nothing, and the passes given back, while neither is asked.
 */
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { drawScreenPass, screenPassPipeline, screenPassReady } from '../../diagnostic/see/screenPass.ts'
import { createTextOverlay, TEXT_LINE } from '../../diagnostic/see/textOverlay.ts'
import { DEBUG_COLORS } from '../../diagnostic/see/debugLines.ts'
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

/** Each view's text of the debug views (`viewState`), made by its first image that shows one on the device it is drawn with: given back,
 *  retired with the image that may still name it, once the view shows none, is let go (`PassSlotCode.releaseView`) or the module
 *  stops. */
export const subsurfaceTexts = viewState<{
  readonly text: ReturnType<typeof createTextOverlay>
  readonly device: GPUDevice
}>(({ text, device }) => text.dispose(device))

/** Writes the table of the pixel the debug cursor points at, from the pixel (50, 50): what the kernel found of its lighting and its recombine. */
function writePixelTable(
  text: ReturnType<typeof createTextOverlay>,
  found: Float32Array,
  at: readonly [number, number],
  alpha: boolean,
) {
  const { lines } = text
  const f = (field: number, count: number) =>
    Array.from(found.subarray(field, field + count), (v) => v.toFixed(4)).join(' ')
  const rows: [string, number][] = []
  const row = (name: string, value: string, color: number) =>
    rows.push([`${name.padEnd(18)}: ${value}`, color])
  if (found[PIXEL_FIELDS.isProfile] === 0) return
  const combined = found.subarray(PIXEL_FIELDS.combined, PIXEL_FIELDS.combined + 4)
  const luminance = 0.3 * combined[0]! + 0.59 * combined[1]! + 0.11 * combined[2]!
  const { white, silver, emerald, orange, yellow, green } = DEBUG_COLORS
  const title = (name: string) => rows.push([name, emerald])
  title('=== SSS Debug ===')
  rows.push(['', white])
  row('Coordinate', `${at[0]} ${at[1]}`, orange)
  row('Format', alpha ? 'RGBA' : 'RGB', white)
  row('CombinedColor', f(PIXEL_FIELDS.combined, 3), orange)
  row('CombinedLuminance', luminance.toFixed(4), orange)
  row('SceneColor.a', combined[3]!.toFixed(4), silver)
  rows.push(['', white])
  row('Diffuse', f(PIXEL_FIELDS.diffuse, 3), green)
  row('Specular', f(PIXEL_FIELDS.specular, 3), yellow)
  rows.push(['', white])
  title('=== Recombine ===')
  rows.push(['', white])
  row('ProfileId', String(found[PIXEL_FIELDS.profile]), orange)
  row('StoredBaseColor', f(PIXEL_FIELDS.baseColour, 3), orange)
  row('Tint', f(PIXEL_FIELDS.tint, 3), orange)
  row('LerpFactor', (1).toFixed(4), orange)
  row('SSSColor (blur)', f(PIXEL_FIELDS.scattered, 3), DEBUG_COLORS.blue)
  rows.push(['', white])
  row('SSS Diffuse', f(PIXEL_FIELDS.scatteredLight, 3), green)
  row('SSS Specular', f(PIXEL_FIELDS.specular, 3), yellow)
  row('Final', f(PIXEL_FIELDS.final, 3), white)
  rows.forEach(([line, color], i) => lines.text(line, 50, 50 + i * TEXT_LINE, color))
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
  if (!held) subsurfaceTexts.set(gpu, (held = { text: createTextOverlay(device), device }))
  const { text } = held
  text.begin(cam)
  if (map) {
    const made = visualizePrograms(device)
    const pipeline = screenPassReady(made.pipeline)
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
    text.lines.text(entryString(0, DEFAULT_SKIN), 30, 28 + 3 * TEXT_LINE, white, 1)
    const { profiles } = source
    for (let at = 0; at < profiles.length; at++)
      text.lines.text(entryString(at + 1, profiles[at]!), 30, 28 + (4 + at) * TEXT_LINE, white, 1)
  }
  if (pixel) {
    writePixelTable(
      text,
      pixel.found,
      [Math.round(pixel.found[0]!), Math.round(pixel.found[1]!)],
      true,
    )
  }
  text.encode(encoder, gpu.displayView, gpu.displaySize, cam)
}
