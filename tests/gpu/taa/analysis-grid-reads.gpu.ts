// The shading analysis's grid reads (`analysisGridWgsl.ts`), run on Dawn on a generated pattern: at
// the step 2 a grid texel's quad is the mean of its image's four texels and of its flicker luma's,
// the OR of its reprojection words' flags, the least of their edges, the most its texels move, and
// the texel of its closest surface; a quad past the drawn image's odd edge holds its texels inside
// it, the textures' texels past the drawn image never read; at rest every grid texel, the odd edge's
// too, brings its histories from its own centre in the last image's grid (`screenOfQuad`); at the
// step 1 each read is the texel's own. Each claim is checked against its mutant — the shipped text with one operator changed —,
// whose reads must fail its checks at one grid texel at least: a proof no mutant breaks proves nothing.
//
//   node bench/dawn/proofs.ts tests/gpu/taa/analysis-grid-reads.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslProgram } from '../../../packages/math/src/wgsl/assemble.ts'
import { wgslBlock } from '../../../packages/math/src/wgsl/decl.ts'
import { TAA_VIEW_WGSL } from '../../../packages/sdk-browser/src/post/taa/bindingsWgsl.ts'
import { ndcToPixel } from '../../../packages/math/src/wgsl/projection.ts'
import { ANALYSIS_GRID_WGSL } from '../../../packages/sdk-browser/src/post/taa/analysisGridWgsl.ts'
import { runOnDawn } from '../../kit/device/onDawn.ts'
import { runOnDevice } from '../../kit/device/deviceProof.ts'
import { postSamplers } from '../../../packages/sdk-browser/src/gpu/core/postSamplers.ts'
import { bufferWords, dispatchOnce, viewWords } from './analysisGridKit.ts'
import { filledTexture } from '../../kit/device/computeReadback.ts'
import {
  computeBufferEntry,
  computeSamplerEntry,
  computeTextureEntry,
  computeUniformEntry,
  sequentialEntries,
} from '../../../packages/sdk-browser/src/gpu/core/computeBindings.ts'
import { maxOf, minOf } from '../../../packages/math/src/sequence/lists.ts'
import { uniformBuffer } from '../../../packages/sdk-browser/src/gpu/core/uniformBlock.ts'
import { mean } from '../../../packages/math/src/scalar/quantile.ts'

/** The drawn image, odd on both axes, inside textures larger than it whose extra texels hold
 *  values no read may take. */
const [W, H] = [7, 5]
const [AW, AH] = [10, 8]
const SPILL = 200

/** The pattern: per texel of the textures, a colour, a flicker luma byte, a word (flags in its low
 *  byte, the edge in the next), the moving byte, a depth — a spill past the drawn image. */
function pattern() {
  const texel = (x: number, y: number) => x + AW * y
  const inside = (x: number, y: number) => x < W && y < H
  const color = new Float32Array(AW * AH * 4),
    luma = new Uint8Array(AW * AH),
    words = new Uint32Array(AW * AH),
    marks = new Uint8Array(AW * AH * 4),
    depth = new Uint16Array(AW * AH)
  for (let y = 0; y < AH; y++)
    for (let x = 0; x < AW; x++) {
      const i = texel(x, y),
        spill = !inside(x, y)
      color.set(spill ? [SPILL, SPILL, SPILL, 1] : [x * 0.25, y * 0.5, (x * y) % 3, 1], i * 4)
      luma[i] = spill ? 255 : (x * 37 + y * 11) % 200
      const flags = spill ? 0xff : 1 << ((x + 3 * y) % 6)
      words[i] = flags | ((spill ? 0 : 40 + ((x * 29 + y * 53) % 200)) << 8)
      marks[i * 4 + 2] = spill ? 255 : (x * 17 + y * 7) % 251
      depth[i] = spill ? 65535 : ((x * 7919 + y * 104729) % 60000) + 1
    }
  return { color, luma, words, marks, depth, texel }
}

/** What the reads give for grid texel `(gx, gy)` at `step`, worked out on the CPU from `p`: the
 *  quad's texels, those past the drawn image held to the last inside it. */
function expected(p: ReturnType<typeof pattern>, gx: number, gy: number, step: 1 | 2) {
  const quad = [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ]
    .slice(0, step * step)
    .map(([dx, dy]) => [Math.min(gx * step + dx, W - 1), Math.min(gy * step + dy, H - 1)])
  const at = quad.map(([x, y]) => p.texel(x, y))
  let closest = 0
  for (let k = 1; k < at.length; k++) if (p.depth[at[k]] > p.depth[at[closest]]) closest = k
  return {
    color: [0, 1, 2].map((c) => mean(at.map((i) => p.color[i * 4 + c]))),
    luma: mean(at.map((i) => p.luma[i] / 255)),
    flags: at.reduce((or, i) => or | (p.words[i] & 0xff), 0),
    edge: minOf(at.map((i) => (p.words[i] >> 8) & 0xff)),
    moving: maxOf(at.map((i) => p.marks[i * 4 + 2])),
    closest: quad[closest],
  }
}

/** The kernel over the grid block `grid` (its text, under `name`): each grid texel's reads, three
 *  vectors of the output a texel. */
const kernel = (name: string, grid: string) =>
  wgslProgram(
    `@group(0) @binding(0) var<uniform> view:TaaView;
@group(0) @binding(1) var current:texture_2d<f32>;
@group(0) @binding(2) var measuredLuma:texture_2d<f32>;
@group(0) @binding(3) var reprojected:texture_2d<u32>;
@group(0) @binding(4) var marks:texture_2d<u32>;
@group(0) @binding(5) var depth:texture_depth_2d;
@group(0) @binding(6) var historySampler:sampler;
@group(0) @binding(7) var nearestSampler:sampler;
@group(0) @binding(8) var<storage,read_write> out:array<vec4f>;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id:vec3u){
 let q=vec2i(id.xy);let size=gridSize();
 if(any(q>=size)){return;}
 let i=(u32(q.y)*u32(size.x)+u32(q.x))*3u;
 out[i]=vec4f(quadColor(q),quadMeasuredLuma(q));
 let w=quadWord(q);
 out[i+1u]=vec4f(f32(w&0xffu),f32((w>>8u)&0xffu),f32(quadMoving(q)),0.0);
 out[i+2u]=vec4f(vec2f(quadClosest(q)),ndcToPixel(screenOfQuad(q),view.render.xy/f32(STEP)));
}`,
    [
      TAA_VIEW_WGSL,
      ndcToPixel,
      wgslBlock(`PROOF_GRID_${name}_WGSL`, ANALYSIS_GRID_WGSL.deps, grid),
    ],
  )

/** The kernel's bindings. */
const ENTRIES: GPUBindGroupLayoutEntry[] = [
  computeUniformEntry(0),
  ...(['unfilterable-float', 'float', 'uint', 'uint', 'depth'] as const).map((sampleType, k) =>
    computeTextureEntry(k + 1, sampleType),
  ),
  computeSamplerEntry(6, 'filtering'),
  computeSamplerEntry(7, 'non-filtering'),
  computeBufferEntry(8, 'storage'),
]

/** The kernel of `grid`, the grid block's text named `name`, run at `step` over the pattern: its
 *  outputs. */
async function reads(device: GPUDevice, name: string, grid: string, step: 1 | 2) {
  const p = pattern()
  const bytes = (data: ArrayBufferView) => new Uint8Array(data.buffer as ArrayBuffer)
  const view = viewWords([W, H], [AW, AH])
  const uniform = uniformBuffer(device, 'analysis grid view', view.byteLength)
  device.queue.writeBuffer(uniform, 0, view)
  const [gw, gh] = [Math.ceil(W / step), Math.ceil(H / step)]
  const out = device.createBuffer({
    size: gw * gh * 3 * 16,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
  })
  const samplers = postSamplers(device)
  const errors = await dispatchOnce(
    device,
    kernel(name, grid),
    device.createBindGroupLayout({ entries: ENTRIES }),
    sequentialEntries([
      { buffer: uniform },
      filledTexture(device, 'rgba32float', [AW, AH], bytes(p.color), 16).createView(),
      filledTexture(device, 'r8unorm', [AW, AH], bytes(p.luma), 1).createView(),
      filledTexture(device, 'r32uint', [AW, AH], bytes(p.words), 4).createView(),
      filledTexture(device, 'rgba8uint', [AW, AH], bytes(p.marks), 4).createView(),
      filledTexture(device, 'depth16unorm', [AW, AH], bytes(p.depth), 2).createView(),
      samplers.clamped,
      samplers.point,
      { buffer: out },
    ]),
    [Math.ceil(gw / 8), Math.ceil(gh / 8)],
    { STEP: step },
  )
  assert.deepEqual(errors, [])
  const { f32 } = await bufferWords(device, out, gw * gh * 3 * 16)
  return { p, f32, gw, gh }
}

/** The grid texels whose reads at `step` differ from the CPU's, by what. */
function misses(run: Awaited<ReturnType<typeof reads>>, step: 1 | 2) {
  const { p, f32, gw, gh } = run
  const found: string[] = []
  const near = (a: number, b: number, within: number) => Math.abs(a - b) <= within
  for (let gy = 0; gy < gh; gy++)
    for (let gx = 0; gx < gw; gx++) {
      const e = expected(p, gx, gy, step),
        o = (gy * gw + gx) * 12
      const checks = {
        mean: e.color.every((c, k) => near(f32[o + k], c, 1e-5 * (1 + Math.abs(c)))),
        // A bilinear tap of eight-bit texels: within a step of the filter's weights at the edge.
        luma: near(f32[o + 3], e.luma, 1 / 256),
        or: f32[o + 4] === e.flags,
        least: f32[o + 5] === e.edge,
        most: f32[o + 6] === e.moving,
        closest: f32[o + 8] === e.closest[0] && f32[o + 9] === e.closest[1],
        // At rest the place in the last image's grid its histories are read at: its own centre.
        place: near(f32[o + 10], gx + 0.5, 1e-4) && near(f32[o + 11], gy + 0.5, 1e-4),
      }
      for (const [what, held] of Object.entries(checks))
        if (!held) found.push(`${what} at ${gx},${gy}`)
    }
  return found
}

/** The shipped block with one claim broken each, by name. */
const MUTANTS: Record<string, [string, string]> = {
  mean: ['return (a+b+d+e)*0.25;', 'return a;'],
  luma: ['return textureSampleLevel(measuredLuma,', 'return 0.0*textureSampleLevel(measuredLuma,'],
  or: ['((w.x|w.y|w.z|w.w)&0xffu)', '(w.w&0xffu)'],
  least: [
    'min(min(edges.x,edges.y),min(edges.z,edges.w))',
    'max(max(edges.x,edges.y),max(edges.z,edges.w))',
  ],
  most: ['return max(max(m.x,m.y),max(m.z,m.w));', 'return min(min(m.x,m.y),min(m.z,m.w));'],
  closest: ['if(held.y>nearest){at=c+vec2i(1);}', ''],
  held: ['if(out.x){g.y=g.x;g.z=g.w;}', ''],
  place: [
    'uvToNdc((vec2f(q)+0.5)*f32(STEP)*view.render.zw)',
    'uvToNdc(quadCentre(q)*view.render.zw)',
  ],
}

test("the grid's pooled reads are the mean, the OR, the least and the most they claim", async () => {
  const result = (await runOnDawn(
    () =>
      runOnDevice(async (device, _events, out: Record<string, unknown>) => {
        const shipped = ANALYSIS_GRID_WGSL.text
        out.pooled = misses(await reads(device, 'SHIPPED', shipped, 2), 2)
        out.own = misses(await reads(device, 'SHIPPED_FINE', shipped, 1), 1)
        const mutants: Record<string, number> = {}
        for (const [name, [from, to]] of Object.entries(MUTANTS)) {
          assert.ok(shipped.includes(from), `mutant ${name}: the text no longer holds ${from}`)
          const mutant = await reads(device, name.toUpperCase(), shipped.replace(from, to), 2)
          mutants[name] = misses(mutant, 2).length
        }
        out.mutants = mutants
      }),
    undefined,
  )) as { pooled: string[]; own: string[]; mutants: Record<string, number>; error?: string }
  assert.equal(result.error ?? null, null, String(result.error))
  assert.deepEqual(result.pooled, [], 'the step 2 reads')
  assert.deepEqual(result.own, [], "the step 1 reads, each texel's own")
  console.log('grid reads: checks each mutant fails (0: unseen)', result.mutants)
  for (const [name, failed] of Object.entries(result.mutants))
    assert.ok(failed > 0, `the mutant ${name} passes: the proof does not see it`)
})
