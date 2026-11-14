// A glass pixel's reflection history read on the device (`glassPixel.ts`, #1598): the reflections'
// own program (`reflectionTraceShader`, as the engine's kernels are made of it), its accumulation
// noted (`noteGates`), with one entry more, `glassPixel`, dispatched once a surface over the
// accumulation's own group 0 of the image's parity, the image's reflection group and a group of its
// own. It stages the pixel's tile as the accumulation does, runs `temporalPixel` for the pixel and
// writes the gates it met, its counts, the last image's texel and its own; a second dispatch over
// the other parity's group, whose history read is the one the image wrote, writes that texel. No
// engine resource is written: the history the image wrote stays for the next image.
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import type * as Trace from '../../../packages/sdk-browser/src/lighting/reflections/trace/trace.ts'
import type * as Constants from '../../../packages/sdk-browser/src/lighting/reflections/constants.ts'
import type * as Image from '../../../packages/sdk-browser/src/lighting/translucencyGi/image.ts'
import type * as Bindings from '../../../packages/sdk-browser/src/gpu/core/computeBindings.ts'
import type * as Filterable from '../../../packages/sdk-browser/src/gpu/core/float32Filterable.ts'
import type * as Slot from '../../../packages/sdk-browser/src/frame/loop/slot.ts'
import type * as Reproject from '../../../packages/sdk-browser/src/post/taa/reprojectHelpersWgsl.ts'
import type { BenchGpu } from '../machine/device.ts'
import { engineModule } from './vanPoseProbe.ts'
import { AT, noteGates, SURFACE_WORDS } from './glassPixelReport.ts'

const LABEL = 'bench glass-pixel'
const ENTRY = 'glassPixel'
/** The surfaces the entry reads, in the order of their words: the opaque one, the transparents' front one. */
export const SURFACES = ['opaque', 'front'] as const

/** What the read takes of the engine, from its own tree. */
export async function loadGlassEngine(root: string) {
  const at = <T>(path: string) => engineModule<T>(root, `packages/sdk-browser/src/${path}`)
  const [trace, constants, image, bindings, filterable, slot, reproject] = await Promise.all([
    at<typeof Trace>('lighting/reflections/trace/trace.ts'),
    at<typeof Constants>('lighting/reflections/constants.ts'),
    at<typeof Image>('lighting/translucencyGi/image.ts'),
    at<typeof Bindings>('gpu/core/computeBindings.ts'),
    at<typeof Filterable>('gpu/core/float32Filterable.ts'),
    at<typeof Slot>('frame/loop/slot.ts'),
    at<typeof Reproject>('post/taa/reprojectHelpersWgsl.ts'),
  ])
  return { trace, constants, image, bindings, filterable, slot, reproject }
}
export type GlassEngine = Awaited<ReturnType<typeof loadGlassEngine>>

/** The entry, its tile `side` the accumulation's; `motion` where the program reads the layers' motion (`frontMotion`). Its group 2
 *  holds the ask — the pixel and its tile's origin; the dispatch's mode (0 the replay, 1 the texel the image wrote) and its words' base —
 *  and the words. */
export const glassEntryWgsl = (
  side: number,
  motion: boolean,
) => `struct GlassAsk{pixel:vec4u,mode:vec4u}
@group(2) @binding(0) var<uniform> glassAsk:GlassAsk;
@group(2) @binding(1) var<storage,read_write> glassOut:array<u32>;
var<private> glassGates:u32;
var<private> glassImages:vec4f;
var<private> glassShares:vec4f;
fn glassNote(bit:u32,on:bool){if(on){glassGates|=bit;}}
fn glassU(i:u32,v:u32){glassOut[glassAsk.mode.y+i]=v;}
fn glassF(i:u32,v:f32){glassU(i,bitcast<u32>(v));}
fn glassTexel(i:u32,t:vec4u){
 glassU(i,select(0u,1u,historyValid(t))|select(0u,2u,historyMover(t)));
 glassF(i+1u,historyCount(t));glassF(i+2u,historyDepth(t));glassF(i+3u,luminance(texelRadiance(t.xy)));
}
fn glassRaw(i:u32,t:vec4u){for(var k=0u;k<4u;k++){glassU(i+k,t[k]);}}
@compute @workgroup_size(${side},${side})
fn ${ENTRY}(@builtin(local_invocation_id) local:vec3u,@builtin(local_invocation_index) lane:u32){
 let coord=vec2i(glassAsk.pixel.xy);
 if(glassAsk.mode.x==1u){
  if(lane==0u){let t=textureLoad(historyIn,coord,0);glassTexel(${AT.written}u,t);glassRaw(${AT.writtenRaw}u,t);glassU(${AT.read}u,1u);}
  return;
 }
 let origin=vec2i(glassAsk.pixel.zw);
 temporalStage(origin,lane);
 workgroupBarrier();
 if(any(vec2i(local.xy)!=coord-origin)){return;}
 glassGates=0u;glassImages=vec4f(0.0);glassShares=vec4f(0.0);
 let flags=surfaceFlagsAt(coord);
 glassU(${AT.reflects}u,select(0u,1u,surfaceReflects(flags)));
 glassF(${AT.rough}u,surfaceTopAt(coord,flags).w);
 glassU(${AT.word}u,reflectionView.temporal.w);
 glassU(${AT.traced}u,reflectionView.traced.x);
 glassF(${AT.setting}u,reflectionView.denoise.x);
 ${motion ? `let m=textureLoad(frontMotion,coord,0).rg;glassF(${AT.motion}u,m.x);glassF(${AT.motion + 1}u,m.y);glassU(${AT.motionRead}u,1u);` : ''}
 glassTexel(${AT.last}u,textureLoad(historyIn,coord,0));
 let out=temporalPixel(coord,local.xy,REFLECTION_LAYER);
 glassU(${AT.gates}u,glassGates);
 for(var k=0u;k<4u;k++){glassF(${AT.images}u+k,glassImages[k]);glassF(${AT.shares}u+k,glassShares[k]);}
 glassTexel(${AT.replay}u,out);
 glassRaw(${AT.replayRaw}u,out);
 glassU(${AT.ran}u,1u);
}`

/** The entry's pipelines, one a surface's layer, over the stages they were made for. */
type GlassKernel = {
  stages: object
  own: GPUBindGroupLayout
  pipelines: GPUComputePipeline[]
  missing: string[]
}
/** The kernel made, the stages one is being made for, and the stages the last one was refused for, with why: none is asked again for them. */
const kernel = {
  made: undefined as GlassKernel | undefined,
  making: undefined as object | undefined,
  refused: undefined as { stages: object; why: string } | undefined,
}

/** Makes the kernel over the view's reflection stages as they stand, off the frame, where none is made or being made for them. */
export function prepareGlass(engine: GlassEngine, device: GPUDevice, rt: WebgpuPagesRuntime) {
  const stages = rt.vis.reflectionPipelines
  if (!stages || [kernel.made?.stages, kernel.making, kernel.refused?.stages].includes(stages))
    return
  kernel.making = stages
  const program = engine.trace.reflectionTraceShader(
    false,
    false,
    'none',
    stages.light,
    undefined,
    undefined,
    undefined,
    engine.filterable.hasFloat32Filterable(device.features),
  )
  const { code, missing } = noteGates(program)
  const motion = /var frontMotion\s*:/.test(code)
  const { computeBufferEntry } = engine.bindings
  device.pushErrorScope('validation')
  const own = device.createBindGroupLayout({
    label: LABEL,
    entries: [computeBufferEntry(0, 'uniform'), computeBufferEntry(1, 'storage')],
  })
  const side = engine.constants.REFLECTION_SIDE
  const module = device.createShaderModule({
    label: LABEL,
    code: `${code}\n${glassEntryWgsl(side, motion)}`,
  })
  const layout = device.createPipelineLayout({
    bindGroupLayouts: [stages.layouts.temporal, stages.group, own],
  })
  const pipelines = [0, 1].map((layer) =>
    device.createComputePipeline({
      label: `${LABEL} ${SURFACES[layer]}`,
      layout,
      compute: { module, entryPoint: ENTRY, constants: { REFLECTION_LAYER: layer } },
    }),
  )
  void device.popErrorScope().then((error) => {
    if (kernel.making !== stages) return
    kernel.making = undefined
    if (error)
      kernel.refused = { stages, why: `the entry did not compile: ${error.message.slice(0, 600)}` }
    else kernel.made = { stages, own, pipelines, missing }
  })
}

/** The kernel over the view's stages as they stand, or why there is none yet. */
function glassKernel(rt: WebgpuPagesRuntime) {
  const stages = rt.vis.reflectionPipelines
  if (!stages) return 'the view has no reflection kernels'
  if (kernel.made?.stages === stages) return kernel.made
  return kernel.refused?.stages === stages ? kernel.refused.why : 'the entry is still compiling'
}

/** What one read gives back: the words of both surfaces (`SURFACE_WORDS` each), the anchors the notes missed, the read's error. */
export interface GlassWords {
  words: Uint32Array | null
  missing: string[]
  error: string | null
}

/** The groups a read dispatches over: the image's reflection resources and its reflection group. */
type Reflection = NonNullable<WebgpuPagesRuntime['gpu']['reflection']>
type Groups = NonNullable<Reflection['trace']['groups']>

/** Encodes, for each surface of `surfaces`, the replay over its group of the image's `parity` and the read of the texel the image wrote
 *  over the other's, into `out`, the reflection group `group` beside them: the asks' buffers it made. */
function encodeGlass(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  made: GlassKernel,
  over: { groups: Groups; group: GPUBindGroup; parity: number; surfaces: readonly number[] },
  ask: { coord: readonly number[]; origin: readonly number[]; out: GPUBuffer },
) {
  const asks: GPUBuffer[] = []
  const pass = encoder.beginComputePass({ label: LABEL })
  for (const layer of over.surfaces)
    for (const mode of [0, 1]) {
      const buffer = device.createBuffer({
        size: 32,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      })
      asks.push(buffer)
      const { coord, origin } = ask
      const words = [coord[0], coord[1], origin[0], origin[1], mode, layer * SURFACE_WORDS, 0, 0]
      device.queue.writeBuffer(buffer, 0, new Uint32Array(words))
      const own = device.createBindGroup({
        label: LABEL,
        layout: made.own,
        entries: [
          { binding: 0, resource: { buffer } },
          { binding: 1, resource: { buffer: ask.out } },
        ],
      })
      const { temporal } = over.groups[SURFACES[layer]]
      pass.setPipeline(made.pipelines[layer])
      // The replay over the image's own group; the texel the image wrote over the other parity's, whose history read it is.
      pass.setBindGroup(0, temporal[mode === 0 ? over.parity : 1 - over.parity])
      pass.setBindGroup(1, over.group)
      pass.setBindGroup(2, own)
      pass.dispatchWorkgroups(1)
    }
  pass.end()
  return asks
}

/** Reads the render pixel `coord` (its tile at `origin`) of each surface the image traced, from what the image left, in one submit after
 *  its work, uncounted: encoded and submitted before it returns, ahead of the next frame, its words landing after. */
export async function readGlass(
  io: { gpu: BenchGpu; device: GPUDevice },
  engine: GlassEngine,
  rt: WebgpuPagesRuntime,
  coord: readonly number[],
  origin: readonly number[],
): Promise<GlassWords> {
  const { device } = io
  const reflection = rt.gpu.reflection
  const groups = reflection?.trace.groups
  const group = engine.image.reflectionGroupOf(rt)
  if (!reflection || !groups || !group)
    return { words: null, missing: [], error: 'the image left no reflection groups' }
  const made = glassKernel(rt)
  if (typeof made === 'string') return { words: null, missing: [], error: made }
  engine.slot.releaseHeld(rt)
  const bytes = SURFACES.length * SURFACE_WORDS * 4
  const usage = GPUBufferUsage
  const out = device.createBuffer({
    size: bytes,
    usage: usage.STORAGE | usage.COPY_SRC | usage.COPY_DST,
  })
  const staging = device.createBuffer({ size: bytes, usage: usage.COPY_DST | usage.MAP_READ })
  // The front surface where this image's trace answered it alone (`ReflectionFrame.front`).
  const surfaces = reflection.frame.front ? [0, 1] : [0]
  const over = { groups, group, parity: reflection.trace.parity, surfaces }
  let asks: GPUBuffer[] = []
  let scope!: Promise<GPUError | null>
  io.gpu.quiet(() => {
    device.pushErrorScope('validation')
    device.queue.writeBuffer(out, 0, new Uint32Array(bytes / 4))
    const encoder = device.createCommandEncoder({ label: LABEL })
    asks = encodeGlass(device, encoder, made, over, { coord, origin, out })
    encoder.copyBufferToBuffer(out, 0, staging, 0, bytes)
    device.queue.submit([encoder.finish()])
    scope = device.popErrorScope()
  })
  const error = await scope
  await staging.mapAsync(GPUMapMode.READ)
  const words = new Uint32Array(staging.getMappedRange().slice(0))
  for (const buffer of [out, staging, ...asks]) buffer.destroy()
  return { words, missing: made.missing, error: error ? error.message.slice(0, 400) : null }
}
