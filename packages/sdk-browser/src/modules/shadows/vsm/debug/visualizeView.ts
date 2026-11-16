import type { EngineCamera } from '../../../../camera/engineCamera.ts'
import { VIRTUAL_SHADOW_MAP_VIEWS } from '../../../../../../sdk-core/src/diagnostic/views.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { retire } from '../../../../gpu/core/frameRetire.ts'
import { wgslProgram } from '../../../../../../math/src/wgsl/assemble.ts'
import { colorMapInferno } from '../../../../../../math/src/wgsl/inferno.ts'
import { debugColor } from '../../../../diagnostic/see/debugLines.ts'
import { createTextOverlay, TEXT_LINE } from '../../../../diagnostic/see/textOverlay.ts'
import {
  SCREEN_PASS_VERTEX,
  drawScreenPass,
  screenPassGroup,
  screenPassPipeline,
} from '../../../../diagnostic/see/screenPass.ts'
import { DISPLAY_FORMAT } from '../../../../scene/targetFormats.ts'
import { chainReady } from '../../../../lighting/deferred/fullscreen.ts'
import { modeConstant, VSM_VISUALIZE_RAY_COLOR_WGSL } from '../projection/visualizeWgsl.ts'
import { vsmMapSettings } from '../../../../lighting/shadows/vsm/frame/vsmMapSettings.ts'
import { vsmGrayscale } from '../../../../lighting/shadows/vsm/debug/pageColorWgsl.ts'
import { vsmVisualizeStateOf } from '../projection/visualizePass.ts'
import {
  disposeVsmVisualizeView,
  visualizeViewStates,
  type ViewState,
} from '../../../../lighting/shadows/vsm/debug/visualizeHeld.ts'

/** The pass that lays a view over the image. */
const PASS = 'Trillion3D shadow map view'

/**
 * The screen pass of the virtual shadow map views: where the layout (`shadowVisualizeLayout`) says, the image in grey with the view over it (the whole image, 0), or the view alone in a
 * thumbnail of a third of the image's width and height at its upper left (1) or over its left half (2). `vizView` holds the display size, the size of the view's target, the layout (`placement`, `layout` being a word WGSL keeps), the mode id
 * and whether one light is shown, and the overdraw scale; the ray count view is turned to its colour here, from the rays traced over the most (`vsmRayCountColor`), and the overdraw view from the draws counted a texel
 * (red), `1 - 2^(-count x scale / 100)` on the inferno map, its alpha a smoothstep of the colour's mean from -0.1 to 0.1 (half where it is black, opaque where it is bright).
 */
const VIEW_WGSL = `struct VizView{display:vec2u,source:vec2u,placement:u32,mode:u32,one:u32,scale:f32,}
@group(0) @binding(0) var<uniform> vizView:VizView;
@group(0) @binding(1) var sceneCopy:texture_2d<f32>;
@group(0) @binding(2) var vizColour:texture_2d<f32>;
const ${modeConstant('virtual-shadow-map-ray-count')}:u32=${VIRTUAL_SHADOW_MAP_VIEWS['virtual-shadow-map-ray-count']}u;
const ${modeConstant('virtual-shadow-map-overdraw')}:u32=${VIRTUAL_SHADOW_MAP_VIEWS['virtual-shadow-map-overdraw']}u;
${SCREEN_PASS_VERTEX}
@fragment fn fsVsmView(@builtin(position) position:vec4f)->@location(0) vec4f{
 let pixel=vec2u(position.xy);
 let scene=textureLoad(sceneCopy,vec2i(pixel),0);
 var region=vizView.display;
 var source=vizView.source;
 if(vizView.placement==1u){region=vizView.display/3u;}
 if(vizView.placement==2u){region.x=vizView.display.x/2u;source.x=source.x/2u;}
 if(vizView.placement>0u&&any(pixel>=region)){discard;}
 let texel=min(vec2u((vec2f(pixel)+0.5)/vec2f(region)*vec2f(source)),source-vec2u(1u));
 var colour=textureLoad(vizColour,vec2i(texel),0);
 if(vizView.mode==${modeConstant('virtual-shadow-map-ray-count')}&&colour.a>0.0){colour=vec4f(vsmRayCountColor(colour.xy,vizView.one!=0u),colour.a);}
 if(vizView.mode==${modeConstant('virtual-shadow-map-overdraw')}){
  let heat=colorMapInferno(1.0-exp2(-colour.r*clamp(vizView.scale/100.0,0.0,1.0)));
  colour=vec4f(heat,smoothstep(-0.1,0.1,dot(heat,vec3f(1.0/3.0))));
 }
 if(vizView.placement>0u){return vec4f(colour.rgb,1.0);}
 let grey=vec3f(dot(scene.rgb,vec3f(0.299,0.587,0.114)));
 return vec4f(mix(grey,colour.rgb,colour.a),scene.a);
}`

const CODE = wgslProgram(VIEW_WGSL, [VSM_VISUALIZE_RAY_COLOR_WGSL, vsmGrayscale, colorMapInferno])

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
  encoder.copyTextureToTexture({ texture: gpu.displayTexture }, { texture: copy }, [
    width,
    height,
  ])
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
        pipeline: screenPassPipeline(device, PASS, CODE, 'fsVsmView'),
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
