// The screen probes round the van's face (`vanPose.ts`, #1598): for the uniform probes of a window
// of tiles about the pixel (e) puts the face on, what the image left of each — its record, its pixel,
// its share of moving rays, its rays' light and ends, its gathered radiance — and, from its own point
// and normal, thirteen marches through the field and the cards as the scene stage marches (`spMarch`:
// each hit's instance, the cards' light there unfaded and the stage's fade); then the integration's and the history's texels about the face pixel, and the
// parameters. One kernel a probe over the view's own resources (`vanProbesReport.ts` says them).
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import type { BenchGpu } from '../machine/device.ts'
import { HIT_FIRST, type Engine, type Kernel, type LightFormat } from './vanPoseProbe.ts'
import { CM, pixelOf, type RayCamera } from './vanPoseReport.ts'
import {
  blockWords,
  faceTexels,
  imagePixel,
  PROBE_DIRECTIONS,
  probeBlocks,
  probeLines,
  probeWindow,
  type ProbeWindow,
} from './vanProbesReport.ts'

const LABEL = 'bench van-pose screen probes'
const ENTRY = 'vanScreenProbes'
const NONE = 0xffffffff
/** How far each march goes, centimetres: past the radiance cache's near reach. */
const REACH = 300
/** The bindings past the hit's reads (`HIT_FIRST` to 23): the integration's and the history's texels, the probes' pixels and moving shares. */
const B = { integrated: 24, history: 25, pixels: 26, moving: 27 } as const

/** Where the hit's reads lie among the kernel's bindings. */
const hitBindings = (engine: Engine) => engine.hit.surfaceHitBindingsFrom(0, HIT_FIRST)

/** The program: one invocation a probe of the window, its block of words written (`blockWords`), the first then the face pixel's texels and the parameters. */
function screenWgsl(engine: Engine, light: LightFormat, filterableMip: boolean) {
  const { at, words } = engine.screen.SCREEN_PROBE_PARAMS
  const vectors = words / 4
  const f = (word: string, value: string) => `vanOut[${word}]=bitcast<u32>(${value});`
  return engine.assemble.wgslProgram(
    `struct VanWindow{tiles:vec4u,sizes:vec4u,pixel:vec4u,bounds:vec4u}
@group(0) @binding(0) var<uniform> vanWindow:VanWindow;
@group(0) @binding(1) var<storage,read_write> vanOut:array<u32>;
@group(0) @binding(2) var vanInfo:texture_2d<f32>;
@group(0) @binding(3) var vanNormal:texture_2d<u32>;
@group(0) @binding(4) var<uniform> vanParams:array<vec4u,${vectors}>;
@group(0) @binding(5) var vanRadiance:texture_2d<u32>;
@group(0) @binding(6) var vanHits:texture_2d<u32>;
@group(0) @binding(7) var vanGather:texture_2d<f32>;
@group(0) @binding(${B.integrated}) var vanIntegrated:texture_2d<u32>;
@group(0) @binding(${B.history}) var vanHistory:texture_2d<u32>;
@group(0) @binding(${B.pixels}) var<storage,read> vanPixels:array<u32>;
@group(0) @binding(${B.moving}) var<storage,read> vanMoving:array<f32>;
const VAN_DIRECTIONS:u32=${PROBE_DIRECTIONS}u;
fn vanParam(word:u32)->u32{return vanParams[word/4u][word%4u];}
fn vanOct(word:u32)->vec3f{
 let e=vec2f(f32(word&255u),f32((word>>8u)&255u))*(2.0/255.0)-1.0;
 let z=1.0-abs(e.x)-abs(e.y);
 let folded=(1.0-abs(e.yx))*select(vec2f(-1.0),vec2f(1.0),e>=vec2f(0.0));
 return normalize(vec3f(select(e,folded,z<0.0),z));
}
fn vanDirection(N:vec3f,k:u32)->vec3f{
 if(k==0u){return N;}
 var polars=array<f32,3>(0.5235988,1.0471976,1.4835299);
 let ring=(k-1u)/4u;
 let azimuth=f32((k-1u)%4u)*1.5707964+select(0.0,0.7853982,ring==1u);
 let t=normalize(cross(N,select(vec3f(1.0,0.0,0.0),vec3f(0.0,1.0,0.0),abs(N.y)<0.9)));
 let b=cross(N,t);
 let polar=polars[ring];
 return normalize(N*cos(polar)+(t*cos(azimuth)+b*sin(azimuth))*sin(polar));
}
fn vanBlock()->u32{
 let T=vanWindow.sizes.x;let G=vanWindow.sizes.y;
 return 8u+2u*T*T+4u*G*G+4u*VAN_DIRECTIONS;
}
@compute @workgroup_size(1) fn ${ENTRY}(@builtin(workgroup_id) wg:vec3u){
 let w=vanWindow.tiles.z;
 let p=wg.x;
 if(p>=w*vanWindow.tiles.w){return;}
 let atlas=vanWindow.tiles.xy+vec2u(p%w,p/w);
 let T=vanWindow.sizes.x;let G=vanWindow.sizes.y;
 let o=p*vanBlock();
 let info=textureLoad(vanInfo,vec2i(atlas),0);
 for(var k=0u;k<4u;k++){vanOut[o+k]=bitcast<u32>(info[k]);}
 let word=textureLoad(vanNormal,vec2i(atlas),0).x;
 let index=atlas.y*vanParam(${at.grid}u)+atlas.x;
 vanOut[o+4u]=word;
 vanOut[o+5u]=vanPixels[index];
 ${f('o+6u', 'vanMoving[index]')}
 vanOut[o+7u]=index;
 for(var t=0u;t<T*T;t++){
  let texel=vec2i(atlas*T+vec2u(t%T,t/T));
  vanOut[o+8u+t]=textureLoad(vanRadiance,texel,0).x;
  vanOut[o+8u+T*T+t]=textureLoad(vanHits,texel,0).x;
 }
 let gathered=o+8u+2u*T*T;
 for(var t=0u;t<G*G;t++){
  let c=textureLoad(vanGather,vec2i(atlas*G+vec2u(t%G,t/G)),0);
  for(var k=0u;k<4u;k++){vanOut[gathered+4u*t+k]=bitcast<u32>(c[k]);}
 }
 let marches=gathered+4u*G*G;
 let N=vanOct(word);
 let bias=bitcast<f32>(vanParam(${at.scene}u));
 let begin=bitcast<f32>(vanParam(${at.motion + 3}u));
 for(var k=0u;k<VAN_DIRECTIONS;k++){
  let m=marches+4u*k;
  ${f('m', 'f32(-2.0)')}
  vanOut[m+1u]=${NONE}u;
  ${f('m+2u', 'f32(-1.0)')}
  ${f('m+3u', 'f32(-1.0)')}
  if(!(info.w>0.0)){continue;}
  let d=vanDirection(N,k);
  let origin=(info.xyz+(N+d)*bias)*100.0;
  let marched=gdfTraceRay(origin,d,begin*100.0,${REACH}.0,1.0,true,false,vec2u(0u),0.0);
  ${f('m', 'marched.hitTime')}
  if(marched.hitTime<0.0){continue;}
  let taken=scGlobalTaken(origin,d,marched,0.01,false,-1.0,false);
  let lit=scEvaluate(taken.taken,vec2u(0u),false);
  let voxel=gdfView.centerExtent[marched.clipmap].w*gdfView.texel;
  vanOut[m+1u]=taken.instance;
  ${f('m+2u', 'select(-1.0,dot(lit.radiance,vec3f(0.2126,0.7152,0.0722)),lit.valid)')}
  ${f('m+3u', 'smoothstep(1.5*voxel,2.0*voxel,marched.hitTime)')}
 }
 if(p!=0u){return;}
 let tail=w*vanWindow.tiles.w*vanBlock();
 for(var t=0u;t<9u;t++){
  let offset=vec2i(i32(t%3u)-1,i32(t/3u)-1);
  let cell=clamp(vec2i(vanWindow.pixel.zw)+offset,vec2i(0),vec2i(vanWindow.bounds.zw)-vec2i(1));
  let pixel=clamp(vec2i(vanWindow.pixel.xy)+offset,vec2i(0),vec2i(vanWindow.bounds.xy)-vec2i(1));
  let a=textureLoad(vanIntegrated,cell,0);
  let b=textureLoad(vanHistory,pixel,0);
  for(var k=0u;k<4u;k++){vanOut[tail+4u*t+k]=a[k];vanOut[tail+36u+4u*t+k]=b[k];}
 }
 for(var k=0u;k<${words}u;k++){vanOut[tail+72u+k]=vanParam(k);}
}`,
    [engine.hit.surfaceHitWgsl(hitBindings(engine), light, filterableMip)],
  )
}

/** The kernel over the screen probes, or why the device refused it. */
export type ScreenKernel = Kernel | { refused: string }

/** The kernel over the screen probes on `device`, for the light the cache of `rt` stores, or why the device refused it. */
export async function openScreenKernel(
  engine: Engine,
  device: GPUDevice,
  rt: WebgpuPagesRuntime,
): Promise<ScreenKernel> {
  const light = engine.light.surfaceCacheLightOf(rt, device)
  const filterableMip = engine.filterable.hasFloat32Filterable(device.features)
  const b = hitBindings(engine)
  const { computeBufferEntry } = engine.bindings
  const texture = (binding: number, sampleType: GPUTextureSampleType): GPUBindGroupLayoutEntry => ({
    binding,
    visibility: GPUShaderStage.COMPUTE,
    texture: { sampleType },
  })
  device.pushErrorScope('validation')
  const layout = device.createBindGroupLayout({
    label: LABEL,
    entries: [
      computeBufferEntry(0, 'uniform'),
      computeBufferEntry(1, 'storage'),
      texture(2, 'unfilterable-float'),
      texture(3, 'uint'),
      computeBufferEntry(4, 'uniform'),
      texture(5, 'uint'),
      texture(6, 'uint'),
      texture(7, 'unfilterable-float'),
      ...engine.hit.surfaceHitLayoutEntries(b, light, filterableMip),
      texture(B.integrated, 'uint'),
      texture(B.history, 'uint'),
      computeBufferEntry(B.pixels, 'read-only-storage'),
      computeBufferEntry(B.moving, 'read-only-storage'),
    ],
  })
  const module = device.createShaderModule({
    label: LABEL,
    code: screenWgsl(engine, light, filterableMip),
  })
  const pipeline = device.createComputePipeline({
    label: LABEL,
    layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
    compute: { module, entryPoint: ENTRY },
  })
  const error = await device.popErrorScope()
  if (error) return { refused: error.message.slice(0, 400) }
  return { light, b, layout, pipeline }
}

/** A read of the screen probes: its words, the side of the records and of the gathered radiance it
 *  read, and its error; or why it read none. */
export type ScreenRead =
  | { error: string }
  | { error: string | null; words: Uint32Array; side: 0 | 1; final: 0 | 1 }

/** Reads the window `ask` of the screen probes of `rt`'s view from what the image left, in one
 *  submit after its work, uncounted. */
export async function readScreenProbes(
  io: { gpu: BenchGpu; device: GPUDevice },
  engine: Engine,
  rt: WebgpuPagesRuntime,
  kernel: ScreenKernel,
  ask: ProbeWindow,
): Promise<ScreenRead> {
  if ('refused' in kernel) return { error: `the kernel refused: ${kernel.refused}` }
  const view = rt.gpu.screenProbes
  if (!view?.indirect) return { error: 'the view casts no screen probes' }
  const { device } = io
  const r = view.resources
  const params = engine.screen.SCREEN_PROBE_PARAMS
  const bytes = (ask.tiles[2] * ask.tiles[3] * blockWords(ask) + 72 + params.words) * 4
  const usage = GPUBufferUsage
  const made = [
    device.createBuffer({ size: 64, usage: usage.UNIFORM | usage.COPY_DST }),
    device.createBuffer({ size: bytes, usage: usage.STORAGE | usage.COPY_SRC }),
    device.createBuffer({ size: bytes, usage: usage.COPY_DST | usage.MAP_READ }),
  ]
  const [place, out, staging] = made
  // This image's records are the side the hand-over turned from; the gathered radiance the
  // conversion read, the spatial filter's last pass's.
  const side = (1 - view.turn) as 0 | 1
  const final = ((view.ranks?.buffers.length ?? 0) % 2) as 0 | 1
  let scope!: Promise<GPUError | null>
  io.gpu.quiet(() => {
    device.pushErrorScope('validation')
    const { tiles, sizes, pixel, bounds } = ask
    device.queue.writeBuffer(place, 0, new Uint32Array([...tiles, ...sizes, ...pixel, ...bounds]))
    const reads = engine.frame.surfaceHitReads(rt, device, undefined, kernel.light)
    const group = device.createBindGroup({
      label: LABEL,
      layout: kernel.layout,
      entries: [
        { binding: 0, resource: { buffer: place } },
        { binding: 1, resource: { buffer: out } },
        { binding: 2, resource: r.info[side] },
        { binding: 3, resource: r.normal },
        { binding: 4, resource: { buffer: r.params } },
        { binding: 5, resource: r.radiance },
        { binding: 6, resource: r.hit },
        { binding: 7, resource: r.gather[final] },
        ...engine.hit.surfaceHitEntries(kernel.b, reads.field, reads.hit),
        { binding: B.integrated, resource: r.integrated },
        { binding: B.history, resource: view.indirect! },
        { binding: B.pixels, resource: { buffer: r.pixels } },
        { binding: B.moving, resource: { buffer: r.moving } },
      ],
    })
    const encoder = device.createCommandEncoder({ label: LABEL })
    const pass = encoder.beginComputePass({ label: LABEL })
    pass.setPipeline(kernel.pipeline)
    pass.setBindGroup(0, group)
    pass.dispatchWorkgroups(ask.tiles[2] * ask.tiles[3])
    pass.end()
    encoder.copyBufferToBuffer(out, 0, staging, 0, bytes)
    device.queue.submit([encoder.finish()])
    scope = device.popErrorScope()
  })
  const error = await scope
  await staging.mapAsync(GPUMapMode.READ)
  const words = new Uint32Array(staging.getMappedRange().slice(0))
  for (const buffer of made) buffer.destroy()
  return { error: error ? error.message.slice(0, 400) : null, words, side, final }
}

/**
 * The screen probes about the face (e) puts the pixel on — the point `line` names, centimetres, and
 * its outward normal —, read from what the image left and said (`probeLines`): the face's pixel in
 * the image drawn, the window of tiles about it, the pixel's view depth. A line alone where the view
 * casts no probes or the face lies behind the eye.
 */
export function faceProbes(
  io: { gpu: BenchGpu; device: GPUDevice },
  engine: Engine,
  rt: WebgpuPagesRuntime,
  kernel: ScreenKernel,
  view: { camera: RayCamera; canvas: GPUTexture | null },
  line: { origin: readonly number[]; normal: readonly number[] },
): Promise<string[]> {
  const say = (what: string) => Promise.resolve([`[bench] van-pose   (s) ${what}`])
  const probes = rt.gpu.screenProbes
  const g = probes?.image
  const image = view.canvas
  if (!probes || !g || !image) return say('no screen probes this image')
  const point = line.origin.map((v) => v / CM)
  const size = [image.width, image.height]
  const canvas = pixelOf(view.camera, size[0], size[1], point)
  if (!canvas) return say('the face lies behind the eye')
  const pixel = imagePixel(canvas, size, [g.width, g.height])
  const window = probeWindow(g, g, pixel, probes.kernels?.features.integrate ?? 1)
  const m = view.camera.matrixWorld.elements
  const depth = -[0, 1, 2].reduce((sum, k) => sum + (point[k] - m[12 + k]) * m[8 + k], 0)
  const face = { point, normal: line.normal, depth, canvas }
  return readScreenProbes(io, engine, rt, kernel, window).then((read) => {
    if (!('words' in read)) return [`[bench] van-pose   (s) ${read.error}`]
    const { words, at } = engine.screen.SCREEN_PROBE_PARAMS
    const texels = faceTexels(read.words, window, words)
    const lines = probeLines(face, window, probeBlocks(read.words, window), texels, at, read)
    return read.error ? [...lines, `[bench] van-pose   (s) the read's error: ${read.error}`] : lines
  })
}
