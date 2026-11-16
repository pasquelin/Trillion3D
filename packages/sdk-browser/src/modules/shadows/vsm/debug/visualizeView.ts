import type { EngineCamera } from '../../../../camera/engineCamera.ts'
import { VIRTUAL_SHADOW_MAP_VIEWS } from '../../../../../../sdk-core/src/diagnostic/views.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { retire } from '../../../../gpu/core/frameRetire.ts'
import { debugColor } from '../../../../diagnostic/see/debugLines.ts'
import { createTextOverlay, TEXT_LINE } from '../../../../diagnostic/see/textOverlay.ts'
import {
  drawScreenPass,
  screenPassGroup,
  screenPassPipeline,
} from '../../../../diagnostic/see/screenPass.ts'
import { DISPLAY_FORMAT } from '../../../../scene/targetFormats.ts'
import { chainReady } from '../../../../lighting/deferred/fullscreen.ts'
import { vsmMapSettings } from '../../../../lighting/shadows/vsm/frame/vsmMapSettings.ts'
import { vsmVisualizeStateOf } from '../projection/visualizePass.ts'
import {
  disposeVsmVisualizeView,
  visualizeViewStates,
  type ViewState,
} from '../../../../lighting/shadows/vsm/debug/visualizeHeld.ts'
import { VSM_VIEW_PROGRAM } from './visualizeViewWgsl.ts'

/** The pass that lays a view over the image. */
const PASS = 'Trillion3D shadow map view'

/** The legend's entries of a view: a label and its colour, for the views that have one. */
const LEGENDS: Readonly<Record<string, readonly (readonly [string, number])[]>> = {
  'virtual-shadow-map-shadow-factor': [
    ['Lit', debugColor(1, 1, 0)],
    ['Shadow', debugColor(0, 0, 1)],
  ],
}
const CACHED_KEPT: readonly [string, number] = ['Cached', debugColor(0, 1, 0)]
const CACHED_REDRAWN: readonly (readonly [string, number])[] = [
  ['All Invalidated', debugColor(1, 0, 0)],
  ['Dynamic Invalidated', debugColor(0, 0, 1)],
  ['Force cached', debugColor(0.75, 1, 0)],
]

/** @internal The legend of the cached-page view: the kept pages are drawn for one light or where only they are asked, the others unless only the kept are. */
export const cachedPageLegend = (oneLight: boolean, cachedOnly: boolean) => [
  ...(oneLight || cachedOnly ? [CACHED_KEPT] : []),
  ...(cachedOnly ? [] : CACHED_REDRAWN),
]

/** @internal The name of a view as the legend writes it: its words, capitalised. */
export const viewTitle = (view: string) =>
  view
    .replace('virtual-shadow-map-', '')
    .split('-')
    .map((word) => word[0]!.toUpperCase() + word.slice(1))
    .join(' ')

/**
 * THE VIRTUAL SHADOW MAP VIEWS (`virtual-shadow-map-shadow-factor` and the eight others, `VIRTUAL_SHADOW_MAP_VIEWS`), over the display image: what the projection of the frame drew
 * (`encodeVsmVisualize`) laid over the image in grey, by the layout of `shadowVisualizeLayout`, with the view's title, the name of the light it shows and its legend at the lower left.
 * Nothing is drawn while the pipeline compiles or the projection drew no view.
 */
export function encodeVsmVisualizeView(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
) {
  const { gpu } = rt
  const diagnostic = rt.run.diagnostic
  const vsm = rt.lights.vsm
  const shown = vsm && vsmVisualizeStateOf(vsm.res)?.result
  if (
    !diagnostic ||
    !(diagnostic in VIRTUAL_SHADOW_MAP_VIEWS) ||
    !gpu.displayView ||
    !gpu.displayTexture
  )
    return disposeVsmVisualizeView(rt)
  if (!shown) return
  const state = viewStateOf(rt, device)
  if (!chainReady(state.pipeline)) return
  const [width, height] = gpu.displaySize
  const copy = displayCopyOf(state, device, width, height)
  const { request } = shown
  const vizSize = vsmVisualizeStateOf(vsm.res)!
  const one = request.light >= 0
  const layout = vsmMapSettings(rt).shadows.shadowVisualizeLayout
  const words = new Uint32Array([
    width,
    height,
    vizSize.width,
    vizSize.height,
    layout,
    request.mode,
    one ? 1 : 0,
    0,
  ])
  new Float32Array(words.buffer)[7] = request.overdrawScale
  device.queue.writeBuffer(state.params, 0, words)
  encoder.copyTextureToTexture({ texture: gpu.displayTexture }, { texture: copy }, [width, height])
  drawScreenPass(encoder, PASS, state.pipeline.get()!, gpu.displayView, [
    screenPassGroup(device, state.pipeline.get()!, [
      { buffer: state.params },
      copy.createView(),
      shown.view,
    ]),
  ])
  // The title, with the light shown, and the legend of the view, at the lower left of the region the view covers.
  const lightName = one ? vsm.plan?.projected[request.light]?.id : undefined
  const legend = legendOf(diagnostic, one, request.cachedOnly, lightName)
  // The lower left of the region the view covers: the thumbnail's, else the image's.
  const top = (layout === 1 ? Math.floor(height / 3) : height) - 100
  drawLegend(state.overlay, encoder, cam, gpu.displayView, gpu.displaySize, legend, top)
}

/** The view's pass, its parameters and its text, made at its first image. */
function viewStateOf(rt: WebgpuPagesRuntime, device: GPUDevice) {
  let state = visualizeViewStates.get(rt)
  if (!state)
    visualizeViewStates.set(
      rt,
      (state = {
        pipeline: screenPassPipeline(device, PASS, VSM_VIEW_PROGRAM, 'fsVsmView'),
        params: device.createBuffer({
          label: PASS,
          size: 32,
          usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        }),
        overlay: createTextOverlay(device),
      }),
    )
  return state
}

/** The copy of the display image the view lays its grey over, made again where the display's size
 *  moved, the old one retired. */
function displayCopyOf(state: ViewState, device: GPUDevice, width: number, height: number) {
  if (state.copy?.width !== width || state.copy.height !== height) {
    if (state.copy) retire(device, state.copy)
    state.copy = device.createTexture({
      label: PASS,
      size: [width, height],
      format: DISPLAY_FORMAT,
      usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING,
    })
  }
  return state.copy
}

/** The view's title, with the name of the light it shows, and its legend's entries. */
function legendOf(
  diagnostic: string,
  one: boolean,
  cachedOnly: boolean,
  lightName: string | undefined,
) {
  const title = viewTitle(diagnostic)
  const entries =
    diagnostic === 'virtual-shadow-map-cached-page'
      ? cachedPageLegend(one, cachedOnly)
      : (LEGENDS[diagnostic] ?? [])
  return { title: lightName ? `${title} (${lightName})` : title, entries }
}

/** The view's title and its legend's entries, written from `top` down over `target`. */
function drawLegend(
  overlay: ViewState['overlay'],
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  target: GPUTextureView,
  size: readonly [number, number],
  { title, entries }: ReturnType<typeof legendOf>,
  top: number,
) {
  overlay.begin(cam)
  overlay.lines.text(title, 8, top - TEXT_LINE, debugColor(1, 1, 1))
  entries.forEach(([label, color], at) => overlay.lines.text(label, 8, top + at * TEXT_LINE, color))
  overlay.encode(encoder, target, size, cam)
}
