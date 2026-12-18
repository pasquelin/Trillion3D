// The spatial anti-aliaser's mask on the analysis grid of 2×2 (`aaAskedWgsl`), run on Dawn: a
// one-texel line whose LDR luma contrast lies between the anti-aliaser's threshold and twice it,
// under a moving object (its grid texels' history rejected) and on revealed background (its texels'
// reprojection words disoccluded), is browsed on every texel whose own 3×3 holds it — the mask the
// base made on the render texels, its contrast in the measurement space past the threshold too —, and
// not where the history is kept. The grid's 2×2 mean halves the line's contrast below the threshold:
// the mutant that tests the pooled grid instead of the texel's own 3×3 misses the line.
//
//   node bench/dawn/proofs.ts tests/gpu/taa/anti-alias-mask.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslProgram } from '../../../packages/math/src/wgsl/assemble.ts'
import { wgslBlock } from '../../../packages/math/src/wgsl/decl.ts'
import { TAA_VIEW, TAA_VIEW_WGSL } from '../../../packages/sdk-browser/src/post/taa/bindingsWgsl.ts'
import {
  SPATIAL_ANTI_ALIASER_MIN_LUMINANCE,
  aaAskedWgsl,
} from '../../../packages/sdk-browser/src/post/taa/spatialAntiAliasingWgsl.ts'
import { REJECTION_BITS } from '../../../packages/sdk-browser/src/post/taa/rejectionBits.ts'
import { REPROJECT_BITS } from '../../../packages/sdk-browser/src/post/taa/reprojectWgsl.ts'
import {
  computeBufferEntry,
  computeTextureEntry,
  computeUniformEntry,
  sequentialEntries,
} from '../../../packages/sdk-browser/src/gpu/core/computeBindings.ts'
import { runOnDawn } from '../../kit/device/onDawn.ts'
import { runOnDevice } from '../../kit/device/deviceProof.ts'
import { bufferWords, dispatchOnce, viewWords } from './analysisGridKit.ts'
import { uniformBuffer } from '../../../packages/sdk-browser/src/gpu/core/uniformBlock.ts'
import { filledTexture } from '../../kit/device/computeReadback.ts'

/** The render texels and the grid of 2×2 over them. */
const [W, H] = [16, 12]
const [GW, GH] = [W / 2, H / 2]
/** The background's and the lines' LDR luma bytes: a contrast of 18/255, past the threshold of
 *  0.05 and below twice it; the lines at the odd columns 5 and 11, each the second texel of its
 *  quad. */
const BACKGROUND = 100,
  LINE = 118,
  LINES = [5, 11]

const lumaAt = (x: number) => (LINES.includes(x) ? LINE : BACKGROUND) / 255
/** The linear grey whose LDR luma (`luma / (0.5 + luma)`, `reprojectWgsl.ts`) is `l`. */
const linearOf = (l: number) => (0.5 * l) / (1 - l)
/** The measurement space the base's shading analysis tested the input's 3×3 box in. */
const measureOf = (x: number) => (x / (x + 0.17)) ** 2

/** Whether the 3×3 around `(x, y)`, each texel held to the image, spans more than the threshold in
 *  `space`. */
function spans(x: number, y: number, space: (x: number) => number) {
  let lo = Infinity,
    hi = -Infinity
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      const v = space(Math.min(Math.max(x + dx, 0), W - 1))
      lo = Math.min(lo, v)
      hi = Math.max(hi, v)
    }
  return hi - lo > SPATIAL_ANTI_ALIASER_MIN_LUMINANCE
}

/** The moving object: the history of the grid texels of the upper left rejected. Revealed: the
 *  render texels of the lower left disoccluded. The right half keeps its history. */
const rejectedAt = (gx: number, gy: number) => gx < GW / 2 && gy < GH / 2
const disoccludedAt = (x: number, y: number) => x < W / 2 && y >= H / 2

/** The base's mask at `(x, y)`: aliasing visible in the measurement space of its own 3×3, and the
 *  history rejected or restarting. */
const baseMask = (x: number, y: number) =>
  spans(x, y, (c) => measureOf(linearOf(lumaAt(c)))) &&
  (rejectedAt(x >> 1, y >> 1) || disoccludedAt(x, y))

/** The kernel over the mask block's text `asked` (named `name`): 1 where the anti-aliaser browses. */
const kernel = (name: string, asked: string) =>
  wgslProgram(
    `@group(0) @binding(0) var<uniform> view:TaaView;
@group(0) @binding(1) var luma:texture_2d<f32>;
@group(0) @binding(2) var rejection:texture_2d<f32>;
@group(0) @binding(3) var reprojected:texture_2d<u32>;
@group(0) @binding(4) var<storage,read_write> out:array<u32>;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id:vec3u){
 let p=vec2i(id.xy);
 if(any(p>=vec2i(view.render.xy))){return;}
 out[u32(p.y)*u32(view.render.x)+u32(p.x)]=select(0u,1u,aaAsked(p)&&aaVisible(aaLumas(p)));
}`,
    [TAA_VIEW_WGSL, wgslBlock(`PROOF_MASK_${name}_WGSL`, aaAskedWgsl('texture').deps, asked)],
  )

const ENTRIES: GPUBindGroupLayoutEntry[] = [
  computeUniformEntry(0),
  computeTextureEntry(1, 'float'),
  computeTextureEntry(2, 'float'),
  computeTextureEntry(3, 'uint'),
  computeBufferEntry(4, 'storage'),
]

/** The mask the block `asked` gives over the pattern, a byte a render texel. */
async function mask(device: GPUDevice, name: string, asked: string) {
  const words = viewWords([W, H], [W, H])
  words.set([2, 0.5, GW, GH], TAA_VIEW.at.shadingStep)
  words.set([GW, GH, 1 / GW, 1 / GH], TAA_VIEW.at.shadingGrid)
  const uniform = uniformBuffer(device, 'anti-alias mask view', words.byteLength)
  device.queue.writeBuffer(uniform, 0, words)
  const luma = new Uint8Array(W * H),
    reprojected = new Uint32Array(W * H),
    rejection = new Uint8Array(GW * GH * 4)
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      luma[y * W + x] = Math.round(lumaAt(x) * 255)
      reprojected[y * W + x] = disoccludedAt(x, y) ? REPROJECT_BITS.disoccluded : 0
    }
  for (let gy = 0; gy < GH; gy++)
    for (let gx = 0; gx < GW; gx++)
      rejection[(gy * GW + gx) * 4 + 3] = rejectedAt(gx, gy) ? REJECTION_BITS.rejected : 0
  const out = device.createBuffer({
    size: W * H * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
  })
  const errors = await dispatchOnce(
    device,
    kernel(name, asked),
    device.createBindGroupLayout({ entries: ENTRIES }),
    sequentialEntries([
      { buffer: uniform },
      filledTexture(device, 'r8unorm', [W, H], luma, 1).createView(),
      filledTexture(device, 'rgba8unorm', [GW, GH], rejection, 4).createView(),
      filledTexture(device, 'r32uint', [W, H], new Uint8Array(reprojected.buffer), 4).createView(),
      { buffer: out },
    ]),
    [W / 8, Math.ceil(H / 8)],
  )
  assert.deepEqual(errors, [])
  return Array.from((await bufferWords(device, out, W * H * 4)).u32)
}

/** The texels where `got` is not the base's mask. */
function misses(got: number[]) {
  const found: string[] = []
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      if (got[y * W + x] !== Number(baseMask(x, y))) found.push(`${x},${y}`)
  return found
}

/** The grid's test in place of the texel's own: the 3×3 of the grid texels around its own, each the
 *  mean of its quad's four lumas. */
const GRID_MUTANT: [string, string] = [
  'lumas[k]=lumaOf(clampTexel(p+vec2i(k%3-1,k/3-1)));',
  'let g=clampTexel(analysisCell(p)*2+2*vec2i(k%3-1,k/3-1));lumas[k]=0.25*(lumaOf(g)+lumaOf(clampTexel(g+vec2i(1,0)))+lumaOf(clampTexel(g+vec2i(0,1)))+lumaOf(clampTexel(g+vec2i(1,1))));',
]

test("the anti-aliaser tests aliasing on its own 3×3, as the base's mask did, never the grid's", async () => {
  // The line is visible on its own 3×3 in the LDR luma and in the base's measurement space alike.
  for (let x = 0; x < W; x++)
    assert.equal(
      spans(x, 0, lumaAt),
      spans(x, 0, (c) => measureOf(linearOf(lumaAt(c)))),
      `column ${x}`,
    )
  const shipped = aaAskedWgsl('texture').text
  assert.ok(shipped.includes(GRID_MUTANT[0]), 'the mask no longer reads its own 3×3')
  const result = (await runOnDawn(
    () =>
      runOnDevice(async (device, _events, out: Record<string, unknown>) => {
        out.shipped = misses(await mask(device, 'SHIPPED', shipped))
        out.grid = misses(
          await mask(device, 'GRID', shipped.replace(GRID_MUTANT[0], GRID_MUTANT[1])),
        )
      }),
    undefined,
  )) as { shipped: string[]; grid: string[]; error?: string }
  assert.equal(result.error ?? null, null, String(result.error))
  assert.deepEqual(result.shipped, [], "the base's mask")
  console.log(`anti-alias mask: the grid mutant misses ${result.grid.length} texels`)
  assert.ok(result.grid.length > 0, 'the grid mutant passes: the proof does not see it')
})
