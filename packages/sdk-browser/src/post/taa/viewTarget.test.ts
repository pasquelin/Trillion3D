// A diagnostic view of the history update stores to a target of its own (`viewOut`,
// `resolveWgsl.ts`): the frames are written as the beauty writes them whatever the view, the
// beauty's program and group are what they were, and the target is counted in the frames' bytes and
// goes with them (`historyTargets.ts`). The update runs in JavaScript from the shipped text.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { destroyRetired } from '../../gpu/core/frameRetire.ts'
import type { ComputeRun } from '../../gpu/core/lazyComputePass.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { TAA_BINDINGS } from './bindingsWgsl.ts'
import { HALF_PRECISION } from './colorSpaceWgsl.ts'
import { frameSequenceOf } from './historyFrames.ts'
import { outputBytes } from './historyResolve.ts'
import { historyFormatsOf } from './historyShape.ts'
import { createTaaHistoryTargets } from './historyTargets.ts'
import { createHistoryUpdate, type HistoryUpdateParts } from './historyUpdate.ts'
import { historySampleLaws } from './historyWgsl.ts'
import type { TaaInputs } from './inputs.ts'
import { FIRST_ANALYSIS_VIEW } from './rejectionShared.ts'
import { createTaaResolves } from './resolve.ts'
import { taaResolveShader, type UpdateOptions } from './resolveWgsl.ts'
import { taaExecutionOf } from './waveOps.ts'

/** The history's side and the render grid's: one workgroup of the plain program, ratio one. */
const SIDE = 8
type Texel = number[]

/** A texture of the grid: its texels, a load, a store, and a sample at the texel a coordinate falls
 *  in — the history is read at a texel's centre, where the Catmull-Rom's other taps weigh none. */
const texture = (fill: Texel) => {
  const texels = Array.from({ length: SIDE * SIDE }, () => [...fill])
  const at = (p: number[]) => {
    const [x, y] = p.map((v) => Math.min(Math.max(v, 0), SIDE - 1))
    return texels[y * SIDE + x]
  }
  return {
    texels,
    size: [SIDE, SIDE],
    load: (p: number[]) => at(p),
    sample: (uv: number[]) => at(uv.map((u) => Math.floor(u * SIDE))),
    store: (p: number[], value: Texel) => void (texels[p[1] * SIDE + p[0]] = [...value]),
  }
}
type Texture = ReturnType<typeof texture>
interface Frame {
  color: Texture
  validity: Texture
}
const frame = (colour: Texel, validity: number): Frame => ({
  color: texture(colour),
  validity: texture([validity, 0, 0, 0]),
})

/** A flat image, every texel's analysis — its history kept whole, the clamp lifted back to it,
 *  no validity dropped, nothing resurrected —, and the scene moving three history pixels an image
 *  to the right (in device units): past the speed at which the clamp holds four samples. */
const COLOUR = [0.25, 0.5, 0.75, 1]
const WORDS = [1, 1, 0, 0]
const MOTION = [0.75, 0]
const LAWS = historySampleLaws(1)
/** What the reprojection field reads, never called: the field is off (`view.fraction.w`). */
const fieldOff = (name: string) => () => {
  throw new Error(`${name}: the field is off`)
}
const FIELD_OFF = Object.fromEntries(
  [
    'decodeReprojectionOffset',
    'decodeReprojectionBoundary',
    'historyWithinBoundary',
    'decodeReprojectionJacobian',
    'reprojectionUpscale',
    'screenVelocity',
  ].map((name) => [name, fieldOff(name)]),
)

/** The pass's uniform for an image showing `shown`: the grid's sizes, the history's laws, the
 *  shading grid of step 1, no jitter; every other field none. */
const viewOf = (shown: number) =>
  new Proxy<Record<string, number[]>>(
    {
      viewport: [SIDE, SIDE, 1 / SIDE, 1 / SIDE],
      render: [SIDE, SIDE, 1 / SIDE, 1 / SIDE],
      params: [0, 0, 0, shown],
      history: [LAWS.samples, LAWS.hysteresis, LAWS.rejectedDrop, LAWS.movingDrop],
      fraction: [LAWS.speedInverse, 1, 0, 0],
      shadingStep: [1, 1, SIDE, SIDE],
      preExposure: [1, 1, 0, 0],
    },
    { get: (fields, name: string) => fields[name] ?? [0, 0, 0, 0] },
  )

type Update = {
  resolve: (wg: number[], lane: number) => void
  encodeVector: (v: Texel) => number
}

/** One image of `program` showing `shown`: every pixel's update, reading `past`, writing `next`
 *  and the view's target `view`. */
function runImage(program: string, shown: number, past: Frame, next: Frame, view: Texture) {
  let vector = 0
  const { resolve, encodeVector } = shaderRun<Update>(program, ['resolve', 'encodeVector'], {
    ...FIELD_OFF,
    view: viewOf(shown),
    history: past.color,
    validityHistory: past.validity,
    historyResurrected: past.color,
    validityResurrected: past.validity,
    historySampler: {},
    historyOut: next.color,
    validityOut: next.validity,
    viewOut: view,
    reprojected: texture([0, 0, 0, 0]),
    vectors: { load: () => [vector, 0, 0, 0] },
    sceneColorAt: () => [...COLOUR],
    analysisAt: () => [...WORDS],
    textureSampleLevel: (t: Texture, _sampler: unknown, uv: number[]) => t.sample(uv),
    textureStore: (t: Texture, p: number[], value: Texel) => t.store(p, value),
  })
  vector = encodeVector(MOTION)
  for (let lane = 0; lane < SIDE * SIDE; lane++) resolve([0, 0, 0], lane)
}

/** Two images of `program` showing `shown` from a history of the image, whole: the frames each
 *  wrote and the view's target. */
function twoImages(program: string, shown: number) {
  const before = frame(COLOUR, 1),
    first = frame([0, 0, 0, 0], 0),
    second = frame([0, 0, 0, 0], 0),
    view = texture([0, 0, 0, 0])
  runImage(program, shown, before, first, view)
  runImage(program, shown, first, second, view)
  return { first, second, view }
}

const BEAUTY = taaResolveShader()
const VIEWED = taaResolveShader(false, undefined, { viewed: true })
/** The pixel (6, 4): its history three pixels left, on screen at both images. */
const AT = 4 * SIDE + 6

test('a view shows at its second image the validity the beauty holds: every frame is written as the beauty writes it, the view to its own target', () => {
  const beauty = twoImages(BEAUTY, 0)
  const held = beauty.second.validity.texels[AT][0]
  // Moving, the clamp holds four samples: the image's 1/16 and the history's 1/4, rounded up.
  assert.equal(held, 80 / 255)
  for (const shown of [1, 2, 3, FIRST_ANALYSIS_VIEW]) {
    const viewed = twoImages(VIEWED, shown)
    for (const written of ['first', 'second'] as const) {
      const own = viewed[written],
        kept = beauty[written]
      assert.deepEqual(own.color.texels, kept.color.texels, `${shown}: ${written}'s colour`)
      assert.deepEqual(own.validity.texels, kept.validity.texels, `${shown}: ${written}'s validity`)
    }
    if (shown === 3) assert.deepEqual(viewed.view.texels[AT], [held, held, held, 1], 'in grey')
  }
  // The beauty's program draws the view in place of the colour — what runs while the viewed one
  // compiles —: its history then holds the grey, whose contrast with the image lifts the speed
  // clamp, and the view shows more history than the beauty holds.
  const inPlace = twoImages(BEAUTY, 3)
  const shownThere = inPlace.second.validity.texels[AT][0]
  assert.equal(shownThere, 96 / 255)
  assert.deepEqual(inPlace.second.color.texels[AT], [shownThere, shownThere, shownThere, 1])
})

/** The view's own lines in a viewed program, which the beauty's lacks or holds on the colour. */
const VIEW_STORE =
  ' if(all(hp<vec2i(textureDimensions(viewOut)))){textureStore(viewOut,hp,vec4f(shownColor));}\n'
const beautyOf = (viewed: string) =>
  viewed
    .replace(/\n@group\(0\) @binding\(23\) var viewOut:texture_storage_2d<\w+,write>;/, '')
    .replace(' var shownColor=color;\n', '')
    .replace(VIEW_STORE, '')
    .replaceAll('{shownColor=', '{color=')
    .replace('var mean=shownColor*0.25;', 'var mean=color*0.25;')

test("the beauty's program is the viewed one but the view's own lines, token for token: no binding more, the view drawn in place of the colour", () => {
  const forms: [boolean, GPUTextureFormat, UpdateOptions][] = [
    [false, 'rgba16float', {}],
    [false, 'rgba16float', { half: true }],
    [true, 'rgba16float', { half: true, wave: { lanes: 32, pinned: false } }],
    [false, 'rg11b10ufloat', { validity: 'r8unorm', half: true, precision: HALF_PRECISION }],
  ]
  assert.equal(TAA_BINDINGS.viewOut, 23)
  for (const [filtered, format, options] of forms) {
    const beauty = taaResolveShader(filtered, format, options)
    const viewed = taaResolveShader(filtered, format, { ...options, viewed: true })
    assert.doesNotMatch(beauty, /viewOut|shownColor/)
    assert.match(viewed, /@binding\(23\) var viewOut:/)
    assert.notEqual(viewed, beauty)
    assert.equal(beautyOf(viewed), beauty, `${filtered} ${format} ${JSON.stringify(options)}`)
  }
})

/** What the update's group names of the analysis: none of the kit's, not checked. */
const ANALYSIS_VIEWS = ['sceneColor', 'vectors', 'rejection', 'reprojected', 'antiAliasing']

test("the beauty's group is the one it was; a shown view's binds the view's target, which the composition reads, counted in the frames' bytes and given back with them", async () => {
  const gpu = fakeDevice()
  const device = gpu.device as GPUDevice
  const execution = taaExecutionOf(device, false, 0, false)
  const resolves = await createTaaResolves(device, execution, false)
  const history = createTaaHistoryTargets(device)
  const formats = historyFormatsOf(device.features, false)
  history.allocate({
    width: SIDE,
    height: SIDE,
    displayWidth: SIDE,
    displayHeight: SIDE,
    sequence: frameSequenceOf(false, 0, 1),
    formats,
    field: false,
    antiAlias: false,
  })
  const views = [...ANALYSIS_VIEWS, 'jacobian', 'boundary'].map((name) => [name, {}])
  const update = createHistoryUpdate(device, {
    resolves,
    history,
    filterHistory: { follow() {}, entries: () => [] },
    analysis: { views: Object.fromEntries(views) },
    resolve: {},
    sampler: {},
    uniform: {},
  } as unknown as HistoryUpdateParts)
  const set: GPUBindGroupDescriptor[] = []
  const steps = {
    pass: () => ({
      setPipeline() {},
      setBindGroup: (_: number, group: GPUBindGroupDescriptor) => void set.push(group),
      dispatchWorkgroups() {},
    }),
  } as unknown as ComputeRun
  const inputs = { current: {} } as TaaInputs
  const slices = { current: 1, previous: 0, resurrection: 0, rolling: 0, resurrects: false }
  const encode = (viewed: boolean) => update.encode(steps, inputs, slices, true, execution, viewed)
  const bound = (group: GPUBindGroupDescriptor, binding: number) =>
    [...group.entries].find((entry) => entry.binding === binding)?.resource
  const viewTextures = () => gpu.textures.filter((t) => t.label === 'Trillion3D TAA view')
  const frameColour = history.frames[1].color,
    bytes = history.bytes

  const madeGroups = () => gpu.bindGroups.length
  assert.equal(encode(false).color, frameColour)
  const beauty = set.at(-1)!,
    groups = madeGroups()
  assert.equal(bound(beauty, TAA_BINDINGS.viewOut), undefined, 'no target bound')
  // The next image makes no group — the layers' history it reads turns, but it resolves none.
  encode(false)
  assert.equal(set.at(-1), beauty)
  // Shown while its program compiles: the beauty's update, its group, no target made.
  assert.equal(encode(true).color, frameColour)
  assert.equal(set.at(-1), beauty)
  assert.equal(madeGroups(), groups, 'no group made')
  assert.equal(history.bytes, bytes)
  assert.equal(history.uncounted(), 0)
  await new Promise((done) => setImmediate(done))

  const shown = encode(true)
  const viewed = set.at(-1)!
  const target = bound(viewed, TAA_BINDINGS.viewOut)
  assert.ok(target, 'the view stored to its own target')
  assert.equal(shown.color, target, 'which the composition reads')
  assert.equal(bound(viewed, TAA_BINDINGS.historyOut), frameColour, 'the frame written beside it')
  const [made] = viewTextures()
  assert.deepEqual([made.width, made.height, made.format], [SIDE, SIDE, formats.color])
  const own = outputBytes(SIDE, SIDE, formats.color)
  assert.equal(history.bytes, bytes + own, "counted in the frames' bytes")
  assert.equal(history.uncounted(), own, 'which the frame adds once')
  assert.equal(history.uncounted(), 0)
  encode(true)
  assert.equal(set.at(-1), viewed)
  assert.equal(viewTextures().length, 1, 'made once')
  assert.equal(madeGroups(), groups + 1, "the view's group, made once")

  // The view off: the beauty's group, the very one, and the frame's colour; no group made.
  assert.equal(encode(false).color, frameColour)
  assert.equal(set.at(-1), beauty)
  encode(false)
  assert.equal(set.at(-1), beauty)
  assert.equal(madeGroups(), groups + 1)

  // Given back with the frames: retired, destroyed after the frame's submit, no byte left.
  history.drop()
  destroyRetired(device)
  assert.ok(gpu.destroyed.includes(made), 'the target destroyed')
  assert.equal(history.bytes, 0)
  assert.equal(history.uncounted(), 0)
})
