import type { EngineCamera } from '../../../../camera/engineCamera.ts'
import { PAGED_SHADOW_MAP_VIEWS } from '../../../../../../sdk-core/src/diagnostic/views.ts'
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
  screenPassReady,
} from '../../../../diagnostic/see/screenPass.ts'
import { DISPLAY_FORMAT } from '../../../../scene/targetFormats.ts'
import { modeConstant, PAGED_SHADOW_VISUALIZE_RAY_COLOR_WGSL } from '../projection/visualizeWgsl.ts'
import { pagedShadowMapSettings } from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowMapSettings.ts'
import { pagedShadowGrayscale } from '../../../../lighting/shadows/pagedShadow/debug/pageColorWgsl.ts'
import { pagedShadowVisualizeStateOf } from '../projection/visualizePass.ts'
import { frameRecord } from '../../../../frame/frameRecord.ts'
import {
  disposePagedShadowVisualizeView,
  visualizeViewStates,
  type ViewState,
} from '../../../../lighting/shadows/pagedShadow/debug/visualizeHeld.ts'

/** The pass that lays a view over the image. */
const PASS = 'Trillion3D shadow map view'

/**
 * The screen pass of the paged shadow map views: where the layout (`shadowVisualizeLayout`) says, the image in grey with the view over it (the whole image, 0), or the view alone in a
 * thumbnail of a third of the image's width and height at its upper left (1) or over its left half (2). `vizView` holds the display size, the size of the view's target, the layout (`placement`, `layout` being a word WGSL keeps), the mode id
 * and whether one light is shown, and the overdraw scale; the ray count view is turned to its colour here, from the rays traced over the most (`pagedShadowRayCountColor`), and the overdraw view from the draws counted a texel
 * (red), `1 - 2^(-count x scale / 100)` on the inferno map, its alpha a smoothstep of the colour's mean from -0.1 to 0.1 (half where it is black, opaque where it is bright).
 */
const VIEW_WGSL = `struct VizView{display:vec2u,source:vec2u,placement:u32,mode:u32,one:u32,scale:f32,}
@group(0) @binding(0) var<uniform> vizView:VizView;
@group(0) @binding(1) var sceneCopy:texture_2d<f32>;
@group(0) @binding(2) var vizColour:texture_2d<f32>;
const ${modeConstant('paged-shadow-map-ray-count')}:u32=${PAGED_SHADOW_MAP_VIEWS['paged-shadow-map-ray-count']}u;
const ${modeConstant('paged-shadow-map-overdraw')}:u32=${PAGED_SHADOW_MAP_VIEWS['paged-shadow-map-overdraw']}u;
${SCREEN_PASS_VERTEX}
@fragment fn fsPagedShadowView(@builtin(position) position:vec4f)->@location(0) vec4f{
 let pixel=vec2u(position.xy);
 let scene=textureLoad(sceneCopy,vec2i(pixel),0);
 var region=vizView.display;
 var source=vizView.source;
 if(vizView.placement==1u){region=vizView.display/3u;}
 if(vizView.placement==2u){region.x=vizView.display.x/2u;source.x=source.x/2u;}
 if(vizView.placement>0u&&any(pixel>=region)){discard;}
 let texel=min(vec2u((vec2f(pixel)+0.5)/vec2f(region)*vec2f(source)),source-vec2u(1u));
 var colour=textureLoad(vizColour,vec2i(texel),0);
 if(vizView.mode==${modeConstant('paged-shadow-map-ray-count')}&&colour.a>0.0){colour=vec4f(pagedShadowRayCountColor(colour.xy,vizView.one!=0u),colour.a);}
 if(vizView.mode==${modeConstant('paged-shadow-map-overdraw')}){
  let heat=colorMapInferno(1.0-exp2(-colour.r*clamp(vizView.scale/100.0,0.0,1.0)));
  colour=vec4f(heat,smoothstep(-0.1,0.1,dot(heat,vec3f(1.0/3.0))));
 }
 if(vizView.placement>0u){return vec4f(colour.rgb,1.0);}
 let grey=vec3f(dot(scene.rgb,vec3f(0.299,0.587,0.114)));
 return vec4f(mix(grey,colour.rgb,colour.a),scene.a);
}`

const CODE = wgslProgram(VIEW_WGSL, [
  PAGED_SHADOW_VISUALIZE_RAY_COLOR_WGSL,
  pagedShadowGrayscale,
  colorMapInferno,
])

/** The legend's entries of a view: a label and its colour, for the views that have one. */
const LEGENDS: Readonly<Record<string, readonly (readonly [string, number])[]>> = {
  'paged-shadow-map-shadow-factor': [
    ['Lit', debugColor(1, 1, 0)],
    ['Shadow', debugColor(0, 0, 1)],
  ],
}
const CACHED_KEPT: readonly [string, number] = ['Cached', debugColor(0, 1, 0)]
/** The title's colour. */
const TITLE_COLOR = debugColor(1, 1, 1)
const CACHED_REDRAWN: readonly (readonly [string, number])[] = [
  ['All Invalidated', debugColor(1, 0, 0)],
  ['Dynamic Invalidated', debugColor(0, 0, 1)],
  ['Force cached', debugColor(0.75, 1, 0)],
]

const CACHED_ONLY: readonly (readonly [string, number])[] = [CACHED_KEPT]
const CACHED_ALL: readonly (readonly [string, number])[] = [CACHED_KEPT, ...CACHED_REDRAWN]
/** A view with no legend. */
const NO_ENTRIES: readonly (readonly [string, number])[] = []

/** @internal The legend of the cached-page view: the kept pages are drawn for one light or where only they are asked, the others
 *  unless only the kept are. One of three lists made once. */
export const cachedPageLegend = (oneLight: boolean, cachedOnly: boolean) =>
  cachedOnly ? CACHED_ONLY : oneLight ? CACHED_ALL : CACHED_REDRAWN

/** @internal The name of a view as the legend writes it: its words, capitalised. */
export const viewTitle = (view: string) =>
  view
    .replace('paged-shadow-map-', '')
    .split('-')
    .map((word) => word[0]!.toUpperCase() + word.slice(1))
    .join(' ')

/** The view's parameters (`VizView`), written in place at each image, the overdraw scale a float among the words. */
const paramWords = new Uint32Array(8)
const paramFloats = new Float32Array(paramWords.buffer)

/** The copy of the display image the view lays its grey over, its source, target and size written in place at each image and
 *  their textures let go after it. */
const copySource = frameRecord({ texture: undefined as unknown as GPUTexture })
const copyTarget = frameRecord({ texture: undefined as unknown as GPUTexture })
const copySize: [number, number] = [0, 0]
/** The pass's one group, written in place at each image and let go after it. */
const viewGroups: GPUBindGroup[] = frameRecord([])

/**
 * THE PAGED SHADOW MAP VIEWS (`paged-shadow-map-shadow-factor` and the eight others, `PAGED_SHADOW_MAP_VIEWS`), over the display image: what the projection of the frame drew
 * (`encodePagedShadowVisualize`) laid over the image in grey, by the layout of `shadowVisualizeLayout`, with the view's title, the name of the light it shows and its legend at the lower left.
 * Nothing is drawn while the pipeline compiles or the projection drew no view.
 */
export function encodePagedShadowVisualizeView(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
) {
  const { gpu } = rt
  const diagnostic = rt.run.diagnostic
  const pagedShadow = rt.lights.pagedShadow
  const shown = pagedShadow && pagedShadowVisualizeStateOf(pagedShadow.res)?.result
  if (
    !diagnostic ||
    !(diagnostic in PAGED_SHADOW_MAP_VIEWS) ||
    !gpu.displayView ||
    !gpu.displayTexture
  )
    return disposePagedShadowVisualizeView(rt)
  if (!shown) return
  const state = viewStateOf(rt, device)
  const pipeline = screenPassReady(device, state.pipeline, rt.run.gate)
  if (!pipeline) return
  // Read by index: a destructured pair walks an iterator, which the image would make.
  const width = gpu.displaySize[0],
    height = gpu.displaySize[1]
  const copy = displayCopyOf(state, device, width, height)
  const { request } = shown
  const vizSize = pagedShadowVisualizeStateOf(pagedShadow.res)!
  const one = request.light >= 0
  const layout = pagedShadowMapSettings(rt).shadows.shadowVisualizeLayout
  paramWords[0] = width
  paramWords[1] = height
  paramWords[2] = vizSize.width
  paramWords[3] = vizSize.height
  paramWords[4] = layout
  paramWords[5] = request.mode
  paramWords[6] = one ? 1 : 0
  paramFloats[7] = request.overdrawScale
  device.queue.writeBuffer(state.params, 0, paramWords)
  copySource.texture = gpu.displayTexture
  copyTarget.texture = copy
  copySize[0] = width
  copySize[1] = height
  encoder.copyTextureToTexture(copySource, copyTarget, copySize)
  copySource.texture = copyTarget.texture = undefined as never
  viewGroups[0] = viewGroup(state, device, pipeline, shown.view)
  drawScreenPass(encoder, PASS, pipeline, gpu.displayView, viewGroups)
  viewGroups[0] = undefined as never
  // The title, with the light shown, and the legend of the view, at the lower left of the region the view covers.
  const lightName = one ? pagedShadow.plan?.projected[request.light]?.id : undefined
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
        pipeline: screenPassPipeline(device, PASS, CODE, 'fsPagedShadowView'),
        params: device.createBuffer({
          label: PASS,
          size: 32,
          usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        }),
        overlay: createTextOverlay(device, rt.run.gate),
      }),
    )
  return state
}

/** The copy of the display image the view lays its grey over, and its view, made again where the
 *  display's size moved, the old one retired. */
function displayCopyOf(state: ViewState, device: GPUDevice, width: number, height: number) {
  if (state.copy?.width !== width || state.copy.height !== height) {
    if (state.copy) retire(device, state.copy)
    state.copy = device.createTexture({
      label: PASS,
      size: [width, height],
      format: DISPLAY_FORMAT,
      usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING,
    })
    state.copyView = state.copy.createView()
  }
  return state.copy
}

/** The pass's group over the parameters, the copy of the image and the view the projection drew
 *  (`shown`): the one the state holds, made again where the pipeline or a view moved. */
function viewGroup(
  state: ViewState,
  device: GPUDevice,
  pipeline: GPURenderPipeline,
  shown: GPUTextureView,
) {
  const copy = state.copyView!
  const { bound } = state
  if (bound?.pipeline === pipeline && bound.copy === copy && bound.shown === shown)
    return bound.group
  const group = screenPassGroup(device, pipeline, [{ buffer: state.params }, copy, shown])
  state.bound = { pipeline, copy, shown, group }
  return group
}

/** The legend the view writes (`legendOf`), the one record every image writes in place: its title made again only where the
 *  view or the light it shows moved. */
const legend = {
  diagnostic: '',
  light: undefined as string | undefined,
  title: '',
  entries: NO_ENTRIES,
}

/** @internal The view's title, with the name of the light it shows, and its legend's entries, written into `legend`. */
export function legendOf(
  diagnostic: string,
  one: boolean,
  cachedOnly: boolean,
  lightName: string | undefined,
) {
  if (legend.diagnostic !== diagnostic || legend.light !== lightName) {
    const title = viewTitle(diagnostic)
    legend.title = lightName ? `${title} (${lightName})` : title
    legend.diagnostic = diagnostic
    legend.light = lightName
  }
  legend.entries =
    diagnostic === 'paged-shadow-map-cached-page'
      ? cachedPageLegend(one, cachedOnly)
      : (LEGENDS[diagnostic] ?? NO_ENTRIES)
  return legend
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
  overlay.lines.text(title, 8, top - TEXT_LINE, TITLE_COLOR)
  for (let at = 0; at < entries.length; at++) {
    const entry = entries[at]!
    overlay.lines.text(entry[0], 8, top + at * TEXT_LINE, entry[1])
  }
  overlay.encode(encoder, target, size, cam)
}
