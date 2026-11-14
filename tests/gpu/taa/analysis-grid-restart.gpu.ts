// A disoccluded render texel restarts its own pixels and no other, the shading analysis on a grid
// of 2×2 or on the render texels: the shipped history update (`taaResolveShader`) run on Dawn over a
// history twice the render size, on a fixed analysis — every grid texel keeping its history —
// twice, once with every reprojection word kept and once with one texel's disoccluded. The pixels
// whose colour or validity differs between the two are the four of that texel, the other three
// texels of its grid texel's quad untouched. A mutant that reads the word at the quad's first texel,
// as a pooled analysis would, moves them: the proof sees it. A resurrected quad (its texels restart
// alike, `quadRestartsAlike`) sends its four texels to that frame, whose words it applies; the
// mutant sending the restarting ones alone does not. A pixel the field sends to a kept neighbour
// while its own texel restarts is clamped fully; the mutant reading the dilated word alone is not.
//
//   node bench/dawn/proofs.ts tests/gpu/taa/analysis-grid-restart.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { IDENTITY_MATRIX4 } from '../../../packages/math/src/matrix/matrix4.ts'
import {
  TAA_BINDINGS,
  TAA_VIEW_BYTES,
  createTaaLayout,
} from '../../../packages/sdk-browser/src/post/taa/bindingsWgsl.ts'
import { namedEntries } from '../../../packages/sdk-browser/src/gpu/core/computeBindings.ts'
import { taaResolveShader } from '../../../packages/sdk-browser/src/post/taa/resolveWgsl.ts'
import { SCENE_TEXEL_WORDS } from '../../../packages/sdk-browser/src/post/taa/colorSpaceWgsl.ts'
import { writeTaaView } from '../../../packages/sdk-browser/src/post/taa/view.ts'
import { createTaaFrameState } from '../../../packages/sdk-browser/src/post/taa/frameState.ts'
import {
  TAA_LEVEL_KNOBS,
  type AnalysisStep,
} from '../../../packages/sdk-browser/src/post/taa/levels.ts'
import { REJECTION_BITS } from '../../../packages/sdk-browser/src/post/taa/rejectionBits.ts'
import { postSamplers } from '../../../packages/sdk-browser/src/gpu/core/postSamplers.ts'
import { TEMPORAL_DEFAULTS } from '../../../packages/sdk-core/src/contracts/temporalOptions.ts'
import type { EngineCamera } from '../../../packages/sdk-browser/src/camera/engineCamera.ts'
import { runOnDawn } from '../../kit/device/onDawn.ts'
import { runOnDevice } from '../../kit/device/deviceProof.ts'
import { readTexture } from '../../kit/device/computeReadback.ts'
import { dispatchOnce, filledTexture } from './analysisGridKit.ts'

/** The render grid, the history at twice it, and the texel disoccluded: not its quad's first. */
const RENDER = 4,
  HISTORY = 8,
  DISOCCLUDED = [1, 2] as const
/** A zero reprojection vector (`encodeVector`), the word a kept texel's; and a disoccluded one's. */
const ZERO_VECTOR = 0x7fff7fff,
  DISOCCLUDED_WORD = 2
/** The field's words: a zero jacobian, a texel left in place, one sent to the texel left of it. */
const ZERO_JACOBIAN = 0x7f7f7f7f,
  NO_BOUNDARY = 5 | (1024 << 4) | (2047 << 15),
  TO_THE_LEFT = 6 | (1024 << 4) | (1024 << 15)

const bytes = (data: ArrayBufferView) => new Uint8Array(data.buffer as ArrayBuffer)
const filled = (count: number, value: number) => new Uint32Array(count).fill(value)

/** The pass uniform of a still view with a history, at the lowest level (no anti-aliaser), the
 *  reprojection field where `field` asks it, the analysis on a grid of `step`. */
function uniformOf(device: GPUDevice, step: AnalysisStep, field: boolean) {
  const uniform = device.createBuffer({
    size: TAA_VIEW_BYTES,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  const state = createTaaFrameState()
  state.hasHistory = true
  state.before = {
    viewProjection: new Float64Array(IDENTITY_MATRIX4),
    eye: new Float64Array(3),
    image: 1,
  }
  const projection = new Float64Array(16)
  projection[0] = projection[5] = 1
  projection[11] = -1
  projection[14] = 0.1
  const cam = { viewProjection: IDENTITY_MATRIX4, eye: [0, 0, 0], projection, perspective: 1 }
  const knobs = TAA_LEVEL_KNOBS.low
  const history = {
    width: HISTORY,
    height: HISTORY,
    scale: 1,
    field,
    fieldSpeed: 0,
    resurrects: false,
    settings: TEMPORAL_DEFAULTS,
  }
  const grid = Math.ceil(RENDER / step)
  writeTaaView(
    device,
    uniform,
    state,
    cam as unknown as EngineCamera,
    [RENDER, RENDER],
    [HISTORY, HISTORY],
    [RENDER, RENDER],
    false,
    false,
    false,
    null,
    0,
    knobs,
    knobs.work,
    1,
    history,
    1,
    undefined,
    { grid: [grid, grid], step },
  )
  return uniform
}

/** The update's colour and validity bytes, each pixel's twelve, over a history of a colour, a frame
 *  to resurrect from of another and a scene colour, each the same everywhere, the reprojection words
 *  `words`, on a grid of `step` whose texel `resurrect` (its index) has the frame to resurrect from
 *  holding the history better, the update's text `code`; where `field`, the field sends the pixels
 *  of `DISOCCLUDED` to the texel left of it. */
async function update(
  device: GPUDevice,
  code: string,
  step: AnalysisStep,
  words: Uint32Array,
  resurrect = -1,
  field = false,
) {
  const grid = Math.ceil(RENDER / step)
  const halves = (r: number, g: number, b: number, a: number) =>
    new Uint32Array([r | (g << 16), b | (a << 16)])
  // Each texel's colour, then its reprojection word beside it (`SCENE_TEXEL_WORDS`).
  const scene = new Uint32Array(RENDER * RENDER * SCENE_TEXEL_WORDS)
  for (let i = 0; i < RENDER * RENDER; i++)
    scene.set([...halves(0x3400, 0x3800, 0x3a00, 0x3c00), words[i]], i * SCENE_TEXEL_WORDS)
  const sceneColor = device.createBuffer({
    size: scene.byteLength,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
  device.queue.writeBuffer(sceneColor, 0, scene)
  const history = filledTexture(
    device,
    'rgba16float',
    HISTORY,
    HISTORY,
    bytes(filled(HISTORY * HISTORY * 2, 0).map((_, k) => (k % 2 ? 0x3c000000 : 0x30003c00))),
    8,
  )
  const validity = filledTexture(
    device,
    'rgba8unorm',
    HISTORY,
    HISTORY,
    bytes(filled(HISTORY * HISTORY, 0xffffffff)),
    4,
  )
  const past = filledTexture(
    device,
    'rgba16float',
    HISTORY,
    HISTORY,
    bytes(filled(HISTORY * HISTORY * 2, 0x3c003c00)),
    8,
  )
  // Every grid texel keeps its history: rejection and lift one, no validity drop, no bit but the
  // resurrected one's.
  const kept = filled(grid * grid, 0x0000ffff)
  if (resurrect >= 0) kept[resurrect] |= REJECTION_BITS.resurrected << 24
  const rejection = filledTexture(device, 'rgba8unorm', grid, grid, bytes(kept), 4)
  const render = (value: number, format: GPUTextureFormat = 'r32uint') =>
    filledTexture(
      device,
      format,
      RENDER,
      RENDER,
      bytes(filled(RENDER * RENDER, value)),
      4,
    ).createView()
  const out = (format: GPUTextureFormat) =>
    device.createTexture({
      size: { width: HISTORY, height: HISTORY },
      format,
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC,
    })
  const [colorOut, validityOut] = [out('rgba16float'), out('rgba8unorm')]
  const boundaries = filled(RENDER * RENDER, NO_BOUNDARY)
  if (field) boundaries[DISOCCLUDED[0] + RENDER * DISOCCLUDED[1]] = TO_THE_LEFT
  const layout = createTaaLayout(device, {
    filtered: false,
    half: false,
    color: 'rgba16float',
    validity: 'rgba8unorm',
  })
  const entries = namedEntries(TAA_BINDINGS, {
    sceneColor: { buffer: sceneColor },
    history: history.createView(),
    historySampler: postSamplers(device).clamped,
    rejection: rejection.createView(),
    vectors: render(ZERO_VECTOR),
    antiAliasing: render(0, 'rgba8uint'),
    view: { buffer: uniformOf(device, step, field) },
    validityHistory: validity.createView(),
    historyResurrected: past.createView(),
    validityResurrected: validity.createView(),
    jacobian: render(ZERO_JACOBIAN),
    boundary: filledTexture(device, 'r32uint', RENDER, RENDER, bytes(boundaries), 4).createView(),
    historyOut: colorOut.createView(),
    validityOut: validityOut.createView(),
  })
  const errors = await dispatchOnce(
    device,
    code,
    layout,
    entries,
    [HISTORY / 8, HISTORY / 8],
    undefined,
    'resolve',
  )
  assert.deepEqual(errors, [])
  const [color, valid] = await Promise.all([
    readTexture(device, colorOut, 8),
    readTexture(device, validityOut, 4),
  ])
  return { color, valid }
}

/** The history pixels whose colour or validity differs between the update with every word kept and
 *  the one with `DISOCCLUDED` disoccluded, on a grid of `step`, the update's text `code`, the field
 *  sending its pixels to the texel left of it where `field`. */
async function restarted(device: GPUDevice, code: string, step: AnalysisStep, field = false) {
  const kept = filled(RENDER * RENDER, 0)
  const disoccluded = kept.slice()
  disoccluded[DISOCCLUDED[0] + RENDER * DISOCCLUDED[1]] = DISOCCLUDED_WORD
  return differing(
    await update(device, code, step, kept, -1, field),
    await update(device, code, step, disoccluded, -1, field),
  )
}

/** The history pixels whose colour or validity differs between the updates `a` and `b`. */
function differing(a: Awaited<ReturnType<typeof update>>, b: Awaited<ReturnType<typeof update>>) {
  const pixels: string[] = []
  for (let p = 0; p < HISTORY * HISTORY; p++) {
    const differs = (x: Uint8Array, y: Uint8Array, n: number) =>
      x.subarray(p * n, p * n + n).some((v, k) => v !== y[p * n + k])
    if (differs(a.color, b.color, 8) || differs(a.valid, b.valid, 4))
      pixels.push(`${p % HISTORY},${Math.floor(p / HISTORY)}`)
  }
  return pixels
}

/** The pixels differing, on the grid of 2×2, as the quad holding `DISOCCLUDED` is resurrected or
 *  not, its four texels restarting where `restarting`, none else, the update's text `code`. */
async function resurrected(device: GPUDevice, code: string, restarting: boolean) {
  const words = filled(RENDER * RENDER, 0)
  const at = (DISOCCLUDED[0] & ~1) + RENDER * (DISOCCLUDED[1] & ~1)
  for (const row of restarting ? [at, at + RENDER] : []) words.fill(DISOCCLUDED_WORD, row, row + 2)
  const quad = (DISOCCLUDED[0] >> 1) + (RENDER / 2) * (DISOCCLUDED[1] >> 1)
  return differing(await update(device, code, 2, words), await update(device, code, 2, words, quad))
}

test('a disoccluded render texel restarts its own pixels and no other, on either grid', async () => {
  const shipped = taaResolveShader(false, 'rgba16float', { validity: 'rgba8unorm' })
  const from = 'let word=textureLoad(reprojected,dilatedAt,0).r;'
  assert.ok(shipped.includes(from), 'the update no longer reads the word at its texel')
  const mutant = shipped.replace(
    from,
    'let word=textureLoad(reprojected,analysisCell(dilatedAt)*2,0).r;',
  )
  const quadWide = `let resurrected=(bits&${REJECTION_BITS.resurrected}u)!=0u;`
  assert.ok(shipped.includes(quadWide), 'the update no longer resurrects every texel of its quad')
  const perTexel = shipped.replace(
    quadWide,
    `let resurrected=(bits&${REJECTION_BITS.resurrected}u)!=0u&&(view.shadingStep.x==1.0||isRestarted(word));`,
  )
  const ownReset = /if\(any\(dilatedAt!=at\)\)\{reset=[^\n]*\}/
  assert.match(shipped, ownReset, "the update no longer resets by the pixel's own texel")
  const dilatedOnly = shipped.replace(ownReset, '')
  const result = (await runOnDawn(
    () =>
      runOnDevice(async (device, _events, out: Record<string, unknown>) => {
        out.grid = await restarted(device, shipped, 2)
        out.fine = await restarted(device, shipped, 1)
        out.mutant = await restarted(device, mutant, 2)
        out.resurrectedNone = await resurrected(device, shipped, false)
        out.resurrectedAll = await resurrected(device, shipped, true)
        out.perTexel = await resurrected(device, perTexel, false)
        out.field = await restarted(device, shipped, 2, true)
        out.dilatedOnly = await restarted(device, dilatedOnly, 2, true)
      }),
    undefined,
  )) as Record<string, string[]> & { error?: string }
  assert.equal(result.error ?? null, null, String(result.error))
  assert.deepEqual(result.errors, [])
  // The texel (1, 2) covers the history pixels (2, 4) to (3, 5).
  const own = ['2,4', '3,4', '2,5', '3,5']
  assert.deepEqual(result.grid, own, 'on the grid of 2×2')
  assert.deepEqual(result.fine, own, 'on the render texels')
  assert.notDeepEqual(result.mutant, own, 'the mutant that pools the word passes')
  console.log('restart: the pixels the mutant restarts', result.mutant)
  // Resurrected, none of its texels restarting or all: the quad's history pixels (0, 4) to (3, 7).
  const quad = [4, 5, 6, 7].flatMap((y) => [0, 1, 2, 3].map((x) => `${x},${y}`))
  assert.deepEqual(result.resurrectedNone, quad, 'none of its texels restarting')
  assert.deepEqual(result.resurrectedAll, quad, 'all four restarting')
  assert.notDeepEqual(result.perTexel, quad, 'the mutant that sends restarting texels alone passes')
  // The field sends the restarted texel's pixels to the kept texel left of it: they are clamped fully.
  assert.deepEqual(result.field, own, 'the field: the restarted texel clamped, alone')
  assert.notDeepEqual(result.dilatedOnly, own, 'the dilated-word mutant passes')
  console.log('field restart: the pixels the dilated-word mutant clamps', result.dilatedOnly)
})
