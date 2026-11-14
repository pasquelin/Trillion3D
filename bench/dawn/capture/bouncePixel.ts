// A road pixel's bounce light through the images (#1598, `--instrument bounce-pixel:x,y`): at each image
// of the segments `--instrument-at` names, at the display pixel (x, y), what the screen probes'
// integration read — the jitter of its read, the four probes it picked with their weights, their share
// of moving rays and their light, whether it draws one (`bouncePick`, the integration's own program run
// again over the image's own groups, as `vanPick.ts` does) — and what the temporal pass kept: the frames
// word this image and the last, the light's short memory, the fresh light with its moving share and
// noise, the light kept, the four probes' own history over their texels, and the occlusion — this
// image's search with its occluders' motion, the history's own and what the lighting reads
// (`bounceHistory`, over the view's textures). `bouncePixelReport.ts` says which gate cut the history
// and by how much.
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import type { BenchGpu } from '../machine/device.ts'
import { BOUNCE_AT as A, BOUNCE_WORDS, bounceLines, type BounceRead } from './bouncePixelReport.ts'
import { imageNumber } from './imageNumbers.ts'
import { imageGroupsOf, integrationOf } from './vanPick.ts'
import { watched } from './vanPose.ts'
import type { InstrumentRig } from './vanLock.ts'
import { loadEngine, type Engine } from './vanPoseProbe.ts'
import type { InstrumentAsk } from './vanPoseReport.ts'
import { imagePixel } from './vanProbesReport.ts'

const LABEL = 'bench bounce-pixel'

/** The entry `bouncePick`, appended to the integration's program: its group 2 holds the cell asked and the words. The engine's own
 *  functions as the head at hand writes them: its near share where it reads one (`near`, `spNearMoving`), its four read by their spread
 *  where it reads them so (`bySpread`). */
const pickWgsl = (near: boolean, bySpread: boolean) => `struct BounceAsk{cell:vec4u}
@group(2) @binding(0) var<uniform> bounceAsk:BounceAsk;
@group(2) @binding(1) var<storage,read_write> bounceOut:array<u32>;
fn bounceF(i:u32,v:f32){bounceOut[i]=bitcast<u32>(v);}
@compute @workgroup_size(1) fn bouncePick(){
 let pixel=spIntegratePixel(bounceAsk.cell.xy);
 let s=spSurfaceAt(pixel);
 bounceOut[${A.pixel}]=pixel.x|(pixel.y<<16u);
 bounceOut[${A.kind}]=select(0u,1u,s.lit)|select(0u,2u,s.foliage);
 let depth=spDepthOf(s.P);
 bounceF(${A.depth}u,depth);
 let offset=spJitterOffset(pixel,s,depth);
 bounceF(${A.offset}u,offset.x);bounceF(${A.offset + 1}u,offset.y);
 let picked=spPickProbes(pixel,offset,s,depth);
 var places=picked.atlas;
 for(var corner=0u;corner<4u;corner++){
  let on=picked.weights[corner]>0.0;
  bounceOut[${A.places}u+corner]=places[corner].x|(places[corner].y<<16u);
  bounceF(${A.weights}u+corner,picked.weights[corner]);
  bounceF(${A.moving}u+corner,select(-1.0,probeMoving[spIndexOf(places[corner])],on));
  bounceF(${A.luminance}u+corner,select(-1.0,spProbeLuminance(places[corner],s.N),on));
 }
 let four=spReadsFour(picked${bySpread ? ',spProbesSpread(picked,s.N)' : ''});
 bounceOut[${A.bits}]=select(0u,1u,picked.valid)|select(0u,2u,picked.estimated)|select(0u,4u,four);
 bounceF(${A.inverse}u,sp.motion.y);bounceF(${A.most}u,sp.motion.z);
 bounceOut[${A.longest}]=sp.counts.x;bounceOut[${A.flags}]=sp.mode.z;
 bounceF(${A.near}u,${near ? 'spNearMoving(pixel)' : '-1.0'});
 bounceOut[${A.tile}]=sp.size.z;
}`

/** The entry `bounceHistory`, a program of its own: at the render pixel, the frames words this image and the last, the short memory of
 *  both, the fresh texel of the cell, the light kept; and over the texels of the four probes the pick left (read from its words), how many
 *  hold more than one image, the images' sum, the fewest and the most — the setting's count where its flag is on, else the moving
 *  probes' (the low three bits). And the occlusion (`bent` where the level keeps its bent normal, a word, else half floats): this image's
 *  search at the pixel's texel of it (the two textures' sizes give the reduction), its four words, and the history's occlusion word the
 *  lighting reads and the other turn's (the temporal pass's own, where the young history's filter set the pixel's words aside). */
const historyWgsl = (bent: boolean) => `struct BounceAt{pixel:vec4u,cell:vec4u}
@group(0) @binding(0) var<uniform> bounceAt:BounceAt;
@group(0) @binding(1) var<storage,read_write> bounceOut:array<u32>;
@group(0) @binding(2) var shadingNow:texture_2d<u32>;
@group(0) @binding(3) var shadingLast:texture_2d<u32>;
@group(0) @binding(4) var shortNow:texture_2d<u32>;
@group(0) @binding(5) var shortLast:texture_2d<u32>;
@group(0) @binding(6) var integrated:texture_2d<u32>;
@group(0) @binding(7) var historyNow:texture_2d<u32>;
@group(0) @binding(8) var probeHistory:texture_2d<f32>;
@group(0) @binding(9) var occlusionNow:texture_2d<${bent ? 'u32' : 'f32'}>;
@group(0) @binding(10) var historyLast:texture_2d<u32>;
@compute @workgroup_size(1) fn bounceHistory(){
 let p=vec2i(bounceAt.pixel.xy);
 bounceOut[${A.shadingNow}]=textureLoad(shadingNow,p,0).y;
 bounceOut[${A.shadingLast}]=textureLoad(shadingLast,p,0).y;
 bounceOut[${A.shortNow}]=textureLoad(shortNow,p,0).r;
 bounceOut[${A.shortLast}]=textureLoad(shortLast,p,0).r;
 let fresh=textureLoad(integrated,vec2i(bounceAt.cell.xy),0);
 for(var k=0u;k<4u;k++){bounceOut[${A.fresh}u+k]=fresh[k];}
 bounceOut[${A.kept}]=textureLoad(historyNow,p,0).x;
 let reduced=textureDimensions(occlusionNow);
 let searched=textureLoad(occlusionNow,vec2i(min(vec2u(p)*reduced/textureDimensions(historyNow),reduced-vec2u(1u))),0);
 for(var k=0u;k<4u;k++){bounceOut[${A.occlusion}u+k]=${bent ? 'searched[k]' : 'bitcast<u32>(searched[k])'};}
 bounceOut[${A.occlusionNow}]=textureLoad(historyNow,p,0).w;
 bounceOut[${A.occlusionOwn}]=textureLoad(historyLast,p,0).w;
 bounceOut[${A.bent}]=${bent ? '1u' : '0u'};
 let side=bounceAt.pixel.z;
 let setting=(bounceOut[${A.flags}]&bounceAt.cell.z)!=0u;
 for(var corner=0u;corner<4u;corner++){
  let word=bounceOut[${A.places}u+corner];
  let place=vec2u(word&0xffffu,word>>16u);
  var past=0u;var sum=0u;var least=0xffffffffu;var most=0u;
  for(var t=0u;t<side*side;t++){
   let w=u32(max(textureLoad(probeHistory,vec2i(place*side+vec2u(t%side,t/side)),0).a,0.0));
   let images=select(w&7u,w,setting);
   sum+=images;least=min(least,images);most=max(most,images);
   if(images>1u){past+=1u;}
  }
  let o=${A.history}u+corner*4u;
  bounceOut[o]=past;bounceOut[o+1u]=sum;bounceOut[o+2u]=least;bounceOut[o+3u]=most;
 }
 bounceOut[${A.texels}]=side*side;
}`

/** The two pipelines over the view's integration as it stands (`of`, its group 0's layout): made again where the view's kernels were. */
type Made = {
  of: GPUBindGroupLayout
  pick: GPUComputePipeline
  own: GPUBindGroupLayout
  history: GPUComputePipeline
}
let made: Made | undefined

function pipelines(engine: Engine, device: GPUDevice, rt: WebgpuPagesRuntime): Made | string {
  const integration = integrationOf(engine, rt)
  if (typeof integration === 'string') return integration
  if (made?.of === integration.layout) return made
  const { code } = integration
  const { computeBufferEntry } = engine.bindings
  const own = device.createBindGroupLayout({
    label: LABEL,
    entries: [computeBufferEntry(0, 'uniform'), computeBufferEntry(1, 'storage')],
  })
  const layouts = [integration.layout, engine.reflections.reflectionLayout(device), own]
  const near = code.includes('fn spNearMoving(')
  const bySpread = code.includes('fn spReadsFour(picked:SpPicked,spread:vec2f)')
  // The occlusion the integration reads with the bent normal is a word (`spOcclusionLoad`).
  const bent = code.includes('var occlusionIn:texture_2d<u32>')
  const module = (wgsl: string) => device.createShaderModule({ label: LABEL, code: wgsl })
  const pick = device.createComputePipeline({
    label: LABEL,
    layout: device.createPipelineLayout({ bindGroupLayouts: layouts }),
    compute: { module: module(`${code}\n${pickWgsl(near, bySpread)}`), entryPoint: 'bouncePick' },
  })
  const history = device.createComputePipeline({
    label: LABEL,
    layout: 'auto',
    compute: { module: module(historyWgsl(bent)), entryPoint: 'bounceHistory' },
  })
  return (made = { of: integration.layout, pick, own, history })
}

/** Reads the pixel of display pixel `display` (of a canvas `canvas`) from what the image left, in one submit after its work, uncounted:
 *  the pick in a pass, the history in the next (the integrated texel is the pick's group's storage), or why it read none. */
function readBounce(
  io: { gpu: BenchGpu; device: GPUDevice },
  engine: Engine,
  rt: WebgpuPagesRuntime,
  display: readonly number[],
  canvas: readonly number[],
): Promise<BounceRead> | string {
  const view = rt.gpu.screenProbes
  const g = view?.image
  const groups = imageGroupsOf(engine, rt)
  if (!view || !g || !groups) return 'the view integrates no probes this image'
  const { device } = io
  device.pushErrorScope('validation')
  const made = pipelines(engine, device, rt)
  if (typeof made === 'string') {
    void device.popErrorScope()
    return made
  }
  const integrate = view.kernels?.features.integrate ?? 1
  const pixel = imagePixel(display, canvas, [g.width, g.height])
  const cell = pixel.map((v) => Math.floor(v / integrate))
  // This image's turn is the one the hand-over turned from (`imageGroupsOf`).
  const r = view.resources
  const now = (1 - view.turn) as 0 | 1,
    last = view.turn
  const usage = GPUBufferUsage
  const bytes = BOUNCE_WORDS * 4
  const buffers = [
    device.createBuffer({ size: 16, usage: usage.UNIFORM | usage.COPY_DST }),
    device.createBuffer({ size: 32, usage: usage.UNIFORM | usage.COPY_DST }),
    device.createBuffer({ size: bytes, usage: usage.STORAGE | usage.COPY_SRC }),
    device.createBuffer({ size: bytes, usage: usage.COPY_DST | usage.MAP_READ }),
  ]
  const [pickAsk, historyAsk, out, staging] = buffers as [
    GPUBuffer,
    GPUBuffer,
    GPUBuffer,
    GPUBuffer,
  ]
  let scope!: Promise<GPUError | null>
  io.gpu.quiet(() => {
    const temporal = engine.screen.SCREEN_PROBE_FLAGS.probeTemporal
    device.queue.writeBuffer(pickAsk, 0, new Uint32Array([cell[0]!, cell[1]!, 0, 0]))
    device.queue.writeBuffer(
      historyAsk,
      0,
      new Uint32Array([pixel[0]!, pixel[1]!, g.gather, 0, cell[0]!, cell[1]!, temporal, 0]),
    )
    const own = device.createBindGroup({
      label: LABEL,
      layout: made.own,
      entries: [
        { binding: 0, resource: { buffer: pickAsk } },
        { binding: 1, resource: { buffer: out } },
      ],
    })
    const textures = [
      r.shading[now],
      r.shading[last],
      r.short[now],
      r.short[last],
      r.integrated,
      r.history[now],
      r.probeHistory[now],
      r.occlusion,
      r.history[last],
    ]
    const history = device.createBindGroup({
      label: LABEL,
      layout: made.history.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: historyAsk } },
        { binding: 1, resource: { buffer: out } },
        ...textures.map((resource, k) => ({ binding: 2 + k, resource })),
      ],
    })
    const encoder = device.createCommandEncoder({ label: LABEL })
    const picking = encoder.beginComputePass({ label: LABEL })
    picking.setPipeline(made.pick)
    for (const [at, group] of [...groups, own].entries()) picking.setBindGroup(at, group)
    picking.dispatchWorkgroups(1)
    picking.end()
    const reading = encoder.beginComputePass({ label: LABEL })
    reading.setPipeline(made.history)
    reading.setBindGroup(0, history)
    reading.dispatchWorkgroups(1)
    reading.end()
    encoder.copyBufferToBuffer(out, 0, staging, 0, bytes)
    device.queue.submit([encoder.finish()])
    scope = device.popErrorScope()
  })
  return (async () => {
    const error = await scope
    await staging.mapAsync(GPUMapMode.READ)
    const words = new Uint32Array(staging.getMappedRange().slice(0))
    for (const buffer of buffers) buffer.destroy()
    const image = [g.width, g.height]
    return { words, error: error ? error.message.slice(0, 400) : null, pixel, cell, canvas, image }
  })()
}

/** The bounce pixel read at each image of the segments `ask` names (`armInstrument` before the page opened): `segment` says the segment
 *  that plays, `null` between two; `done` waits for the reads still landing and stops. */
export async function openBouncePixel(ask: InstrumentAsk, root: string, rig: InstrumentRig) {
  const rt = watched.runtime
  if (!rt) throw new Error('BENCH_INSTRUMENT: no runtime of the engine was seen; armed too late?')
  const engine = await loadEngine(root)
  const stochastic = engine.screen.SCREEN_PROBE_FLAGS.stochastic
  const io = { gpu: rig.gpu, device: rig.device }
  const pending: Promise<void>[] = []
  let label: string | null = null,
    index = 0
  const stop = rig.world.onFrame(({ metrics }) => {
    if (label === null) return
    const frame = imageNumber(metrics)
    const head = `[bench] bounce-pixel ${label} image ${++index} (frame ${frame ?? 'held'})`
    // An error of the instrument is said, never thrown into the engine's frame.
    try {
      if (frame === null) return void console.error(`${head}: held, nothing read`)
      const canvas = rig.canvas()
      if (!canvas) return void console.error(`${head}: no image drawn yet`)
      engine.slot.releaseHeld(rt)
      const read = readBounce(io, engine, rt, ask.pixel, [canvas.width, canvas.height])
      if (typeof read === 'string') return void console.error(`${head}: ${read}`)
      pending.push(
        read.then(
          (words) => console.error(bounceLines(head, ask.pixel, words, stochastic).join('\n')),
          (error) => console.error(`${head}: the read failed: ${error}`),
        ),
      )
    } catch (error) {
      console.error(`${head}: the instrument failed: ${(error as Error).stack ?? error}`)
    }
  })
  return {
    /** The segment playing now, by its label and its name, `null` between two. */
    segment(playing: string | null, name = playing) {
      label = playing !== null && ask.at.includes(name!) ? playing : null
      index = 0
    },
    async done() {
      stop()
      await Promise.all(pending)
    },
  }
}
