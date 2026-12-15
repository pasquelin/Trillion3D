// The ground under a meadow of blades (`groundCover.ts`): the cover's colour is the blades' mean
// colour, the rings' share it completes is the one the seeding keeps, the blades drawn and the cover
// make the whole canopy at every distance — no edge at the rings nor at the fade —, the covered graph
// computes the twin's arithmetic, and a terrain with no blades wears the page's material itself.
import test from 'node:test'
import assert from 'node:assert/strict'
import { MaterialGraph } from '../../../../../sdk-core/src/world/material/graph/api.ts'
import { outputMasks } from '../../../../../sdk-core/src/world/material/graph/nodeSpecs.ts'
import type { Pin } from '../../../../../sdk-core/src/world/material/graph/graph.ts'
import { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { World } from '../../../session/world/world.ts'
import { compileGraph } from '../../../materials/graph/compile.ts'
import { COLOR_SAMPLE_WGSL } from '../../../materials/virtual/wgsl.ts'
import { blendLayers } from '../layerBlend.ts'
import { terrainState } from '../state.ts'
import type { GrassBladesEntry } from './bladesStore.ts'
import { bladeColour, bladeLeafArea, bladeOcclusion, type BladeDrawValues } from './blades/blade.ts'
import { hillsTerrain } from './blades/groundClipmap.fixture.ts'
import {
  GROUND_CLIPMAP_LEVELS,
  GROUND_CLIPMAP_SIDE as SIDE,
  GROUND_RANGE_SIDE,
} from './blades/groundClipmapWgsl.ts'
import { bladeSeed, bladeSeedValues, type GroundRead } from './blades/seed.ts'
import { leaves, SEED, variety, view } from './blades/seed.fixture.ts'
import {
  COVER_HEIGHT,
  coverColour,
  coverGraph,
  coverParameter,
  coveredSurface,
  coverValues,
  drawnShare,
  fadeShare,
  holdGroundCover,
  missingDepth,
  ringShare,
  viewCotangent,
  type CoverValues,
} from './groundCover.ts'

const near = (a: number, b: number, tolerance = 1e-9) => Math.abs(a - b) <= tolerance

test('the cover is the colour the blades show on average over the ground they stand on', () => {
  for (const blades of [
    variety(),
    variety({ density: 8000 }, { dryness: 0.6, groundTint: 0.2, tipColor: [0.3, 0.4, 0.1] }),
  ]) {
    const [a, b] = coverColour(blades)
    const draw = {
      ...blades.blades,
      leafArea: bladeLeafArea(blades),
    } as unknown as BladeDrawValues
    const shade = bladeOcclusion(draw, COVER_HEIGHT)
    for (const ground of [
      [0.2, 0.12, 0.05],
      [0.5, 0.45, 0.3],
    ]) {
      // A tone of one half is the variation's mean: the colour is linear in it.
      const blade = bladeColour(
        draw,
        { height: 0, yaw: 0, width: 0, dry: blades.blades.dryness, tone: 0.5 },
        [...ground, 0],
        COVER_HEIGHT,
        shade,
      )
      for (let k = 0; k < 3; k++)
        assert.ok(near(a[k]! + b * ground[k]!, blade[k]!, 1e-12), `${k}: ${blade[k]}`)
    }
  }
})

/** A flat ground the layer weighs 1 on everywhere, about `(x, z)` (`seedDensity.test.ts`). */
function meadowAround(x: number, z: number): GroundRead {
  const texels = GROUND_CLIPMAP_LEVELS * SIDE * SIDE,
    words = new Uint8Array(4 * texels)
  for (let t = 0; t < texels; t++) words.set([255, 0, 255, 255], 4 * t)
  return {
    texels: {
      heights: new Float32Array(texels),
      words,
      ranges: new Float32Array(2 * GROUND_CLIPMAP_LEVELS * GROUND_RANGE_SIDE ** 2),
    },
    origins: Array.from(
      { length: 2 * GROUND_CLIPMAP_LEVELS },
      (_, i) => Math.floor((i & 1 ? z : x) / 2 ** (i >> 1)) - SIDE / 2,
    ),
    grid: { quad: 1, samplesX: 100_001, samplesZ: 100_001 },
  }
}

test('the share of the blades the cover completes is the one the seeding keeps, rings and fade', () => {
  // The rings' first radius at 60 m on a small view: a sparse lattice, every leaf walked.
  const blades = variety({ density: 178, startCullDistance: 60, endCullDistance: 100 })
  const eye: [number, number, number] = [50_000, 1.7, 50_000]
  const uni = bladeSeedValues(blades, 1, SEED, view(eye), [0, 0])!
  const values = coverValues(blades, 200, 1)
  assert.equal(values.reach[1], uni.d0)
  assert.ok(near(uni.d0, 60, 1), `d0 ${uni.d0}`)
  // The near rings (`nearCover`) sow more than the canopy nearer than the bins: none walked here.
  assert.equal(uni.fine, 0)
  const ground = meadowAround(eye[0], eye[2])
  const bins = [
    [12, 26],
    [34, 44],
    [44, 58],
    [64, 78],
    [78, 92],
  ]
  const counted = bins.map(() => 0)
  for (const [x, z, k] of leaves(uni)) {
    const s = bladeSeed(uni, ground, x, z, k)
    if (!s.kept) continue
    const b = bins.findIndex(([lo, hi]) => s.distance >= lo! && s.distance < hi!)
    if (b >= 0) counted[b]++
  }
  const perMetre = blades.density / 100,
    lift = 1.7
  bins.forEach(([lo, hi], b) => {
    // The blades the twin keeps over the bin: its share over each thin ring of ground.
    let expected = 0
    for (let d = lo!; d < hi!; d += 0.01) {
      const r0 = Math.sqrt(d * d - lift * lift),
        r1 = Math.sqrt((d + 0.01) ** 2 - lift * lift)
      expected += Math.PI * (r1 * r1 - r0 * r0) * perMetre * drawnShare(values, 1, d + 0.005)
    }
    const spread = 4 * Math.sqrt(expected) + 0.01 * expected
    assert.ok(
      Math.abs(counted[b]! - expected) <= spread,
      `${lo}–${hi} m: ${counted[b]} blades kept, ${expected.toFixed(0)} expected`,
    )
  })
})

/** The cover's values of the default variety seen at a 1080-line view of 70° (`d0` some 60 m). */
const DEFAULT_VALUES = coverValues(variety(), 540 / Math.tan((35 * Math.PI) / 180), 1)

test('the blades drawn and the cover make the whole canopy at every distance, its rings and its fade', () => {
  const values = DEFAULT_VALUES
  const d0 = values.reach[1]
  assert.ok(d0 > 55 && d0 < 65, `d0 ${d0}`)
  for (const facing of [0.05, 0.3, 0.9])
    for (const w of [1, 0.6, 0.2]) {
      const whole = values.reach[0] * viewCotangent(facing) * w
      for (const d of [5, 20, d0 / 2, 30, 45, d0, 60, 80, 99.99, 100, 150]) {
        const cot = viewCotangent(facing)
        const drawn = values.reach[0] * cot * drawnShare(values, w, d),
          missing = missingDepth(values, w, d, cot)
        assert.ok(near(drawn + missing, whole, 1e-12), `${d} m, w ${w}: ${drawn} + ${missing}`)
        // The ground still seen through the blades drawn, then through the cover, is the canopy's.
        const seen = coveredSurface(
          { colour: [0.3, 0.2, 0.1], roughness: 0.9 },
          [{ values, w }],
          d,
          facing,
        )
        assert.ok(near(Math.exp(-drawn) * (1 - seen.cover), Math.exp(-whole), 1e-12), `${d} m`)
      }
    }
  // No edge: the share drawn is continuous across the rings and the fade.
  for (const d of [d0 / 2, d0, 2 * d0, values.reach[2], values.reach[3]])
    assert.ok(
      near(drawnShare(values, 1, d - 1e-6), drawnShare(values, 1, d + 1e-6), 1e-5),
      `edge at ${d} m`,
    )
  assert.equal(ringShare(d0 / 4, d0), 1)
  assert.ok(near(ringShare(d0, d0), 1 / 4) && near(ringShare(2 * d0, d0), 1 / 16))
  assert.equal(fadeShare(values.reach[3], values.reach[2], values.reach[3]), 1)
  assert.equal(drawnShare(values, 1, 100), 0, 'none drawn past the end: all the canopy covered')
})

test('the cover follows the world density, the weights grown at and its own share', () => {
  const blades = variety({ allowedDensityRange: [0.2, 0.8] })
  const half = coverValues(blades, 800, 0.5),
    whole = coverValues(blades, 800, 1)
  // Half the blades drawn near the eye: the cover lays the other half.
  assert.ok(near(missingDepth(half, 0.8, 5, 1), whole.reach[0] * 0.4))
  assert.equal(missingDepth(whole, 0.8, 5, 1), 0, 'all drawn: nothing laid')
  assert.equal(missingDepth(whole, 0.1, 150, 1), 0, 'under the weights it grows at')
  assert.equal(missingDepth(whole, 0.9, 150, 1), 0, 'over them')
  assert.ok(missingDepth(whole, 0.5, 150, 1) > 0)
  const fixed = coverValues(variety({ enableDensityScaling: false }), 800, 0.5)
  assert.equal(fixed.grow[0], 1, 'a variety that does not scale draws all its blades')
  assert.equal(coverValues(variety({ groundCover: 0 }), 800, 1).reach[0], 0)
  assert.ok(near(coverValues(variety({ groundCover: 0.5 }), 800, 1).reach[0], whole.reach[0] / 2))
})

/** The value of `pin` in `g` at a pixel: its node computed as the program does, for the kinds a
 *  covered graph holds. */
function evaluate(
  g: MaterialGraph,
  pin: Pin,
  at: { weights: number[]; eye: number[]; world: number[]; normal: number[] },
): number[] {
  const node = g.nodes[pin.node]!
  const p = node.props as Record<string, unknown>
  const input = (name: string) => {
    const wired = node.inputs[name]
    if (wired) return evaluate(g, wired, at)
    const constant = p[`const${name[0]!.toUpperCase()}${name.slice(1)}`]
    return constant === undefined ? undefined : [constant as number]
  }
  const each = (f: (...v: number[]) => number, ...args: number[][]) => {
    const width = args.reduce((most, a) => Math.max(most, a.length), 1)
    return Array.from({ length: width }, (_, k) =>
      f(...args.map((a) => (a.length === 1 ? a[0]! : a[k]!))),
    )
  }
  const a = () => input('a')!,
    b = () => input('b')!,
    x = () => input('input') ?? input('x')!
  const toEye = at.eye.map((e, k) => e - at.world[k]!)
  let value: number[]
  switch (node.kind) {
    case 'constant':
      value = [...(p.value as number[])]
      break
    case 'vectorParameter': {
      const held = g.values.get(p.name as string) as number[] | undefined
      value = [...(held ?? (p.value as number[]))]
      break
    }
    case 'textureSample':
      value = at.weights
      break
    case 'cameraPosition':
      value = at.eye
      break
    case 'worldPosition':
      value = at.world
      break
    case 'cameraVector': {
      const l = Math.hypot(...toEye)
      value = toEye.map((v) => v / l)
      break
    }
    case 'vertexNormal':
      value = at.normal
      break
    case 'add':
      value = each((u, v) => u + v, a(), b())
      break
    case 'subtract':
      value = each((u, v) => u - v, a(), b())
      break
    case 'multiply':
      value = each((u, v) => u * v, a(), b())
      break
    case 'divide':
      value = each((u, v) => u / v, a(), b())
      break
    case 'max':
      value = each(Math.max, a(), b())
      break
    case 'min':
      value = each(Math.min, a(), b())
      break
    case 'lerp':
      value = each((u, v, t) => u + (v - u) * t, a(), b(), input('alpha')!)
      break
    case 'length':
      value = [Math.hypot(...x())]
      break
    case 'dot':
      value = [a().reduce((s, v, k) => s + v * b()[k]!, 0)]
      break
    case 'if': {
      const greater = input('aGreaterThanB')!,
        less = input('aLessThanB')!
      value = a()[0]! >= b()[0]! ? greater : less
      break
    }
    default: {
      const unary: Record<string, (v: number) => number> = {
        sqrt: Math.sqrt,
        oneMinus: (v) => 1 - v,
        log2: Math.log2,
        exp2: (v) => 2 ** v,
        exp: Math.exp,
        floor: Math.floor,
        frac: (v) => v - Math.floor(v),
        saturate: (v) => Math.min(Math.max(v, 0), 1),
      }
      const f = unary[node.kind]
      assert.ok(f, `a covered graph holds no ${node.kind}`)
      value = x().map(f)
    }
  }
  const mask = outputMasks(node.kind, node.props)[pin.output] ?? ''
  if (!mask) return value
  return [...mask].map((c) => value['rgba'.indexOf(c)]!)
}

/** The page's graph: two layers blended by `blendLayers`, a roughness of its own. */
function pageGraph() {
  const g = new MaterialGraph('surface')
  const layers = [{ name: 'soil' }, { name: 'grass' }]
  g.output(
    'baseColor',
    blendLayers(g, layers, [g.constant(0.35, 0.25, 0.15), g.constant(0.1, 0.3, 0.05)]),
  )
  g.output('roughness', g.constant(0.9))
  return g
}

const reads = (g: MaterialGraph) => g.nodes.filter((n) => n.kind === 'textureSample').length

test('the covered graph computes the twin’s cover over the page’s own surface', () => {
  const page = pageGraph()
  const g = coverGraph(page, [1, 1])!
  assert.equal(reads(g), reads(page), 'the weights the page reads, read again by none')
  const program = compileGraph(g, { sample: COLOR_SAMPLE_WGSL, derivatives: 'neighbours' })
  assert.ok(program.functions.baseColor && program.functions.roughness, 'its program compiles')
  // A layer the page reads no weights of — a mask — is read by the cover itself.
  assert.equal(reads(coverGraph(page, [5])!), reads(page) + 1)
  const thin = coverValues(variety({ density: 900 }, { tipColor: [0.3, 0.35, 0.1] }), 900, 1)
  const laid: CoverValues[] = [DEFAULT_VALUES, thin]
  laid.forEach((values, slot) => {
    for (const part of ['colour', 'reach', 'grow'] as const)
      g.set(coverParameter(slot, part), values[part])
  })
  for (const [weights, eye, world] of [
    [
      [0.2, 0.8, 0, 0],
      [0, 1.7, 0],
      [3, 0, 4],
    ],
    [
      [0, 1, 0, 0],
      [0, 1.7, 0],
      [40, 0, 20],
    ],
    [
      [0, 1, 0, 0],
      [0, 25, 0],
      [5, 0, 1],
    ],
    [
      [0.5, 0.5, 0, 0],
      [0, 2, 0],
      [80, 0, 30],
    ],
    [
      [0, 1, 0, 0],
      [0, 1.7, 0],
      [130, 0, 0],
    ],
  ]) {
    const at = { weights: weights!, eye: eye!, world: world!, normal: [0, 1, 0] }
    const toEye = at.eye.map((e, k) => e - at.world[k]!),
      d = Math.hypot(...toEye)
    const ground = [0.35, 0.25, 0.15].map(
      (soil, k) => soil * weights![0]! + [0.1, 0.3, 0.05][k]! * weights![1]!,
    )
    const twin = coveredSurface(
      { colour: ground, roughness: 0.9 },
      laid.map((values) => ({ values, w: weights![1]! })),
      d,
      toEye[1]! / d,
    )
    const colour = evaluate(g, g.outputs.baseColor!, at),
      rough = evaluate(g, g.outputs.roughness!, at)
    for (let k = 0; k < 3; k++)
      assert.ok(near(colour[k]!, twin.colour[k], 1e-9), `${d} m: ${colour} ≠ ${twin.colour}`)
    assert.ok(near(rough[0]!, twin.roughness, 1e-9), `${d} m roughness`)
    // All the blades are drawn nearer than the first ring's half, `d0 / 2` (some 31 m): the cover
    // lays nothing there.
    assert.equal(twin.cover > 0, d > 31, `${d} m covers`)
  }
})

test('with no blades nothing is covered: the page’s material is worn, its graph untouched', () => {
  const page = pageGraph()
  const g = coverGraph(page, [])!
  const at = { weights: [0.3, 0.7, 0, 0], eye: [0, 1.7, 0], world: [3, 0, 4], normal: [0, 1, 0] }
  const colour = evaluate(g, g.outputs.baseColor!, at)
  const plain = evaluate(page, page.outputs.baseColor!, at)
  assert.deepEqual(colour, plain)
  // A slot whose values are not written yet covers nothing.
  const unwritten = coverGraph(page, [1])!
  assert.deepEqual(evaluate(unwritten, unwritten.outputs.baseColor!, at), plain)
  assert.equal(coverGraph(new MaterialGraph('surface'), [1]), undefined, 'no base colour, no cover')

  const material = new Material('meshStandard')
  material.graph = page
  const state = terrainState(hillsTerrain(), {} as Object3D, material, () => undefined)
  assert.equal(state.worn, material)
  const frames: (() => void)[] = []
  const world = {
    beforeFrame: (step: () => void) => (
      frames.push(step),
      () => frames.splice(frames.indexOf(step), 1)
    ),
    invalidate: () => {},
  } as unknown as World
  assert.equal(holdGroundCover(world, state, undefined, [])(), undefined)
  assert.equal(state.worn, material, 'no variety of blades: the page’s material itself')
  assert.equal(state.cover, null)
  const entry = { layer: 1, variety: variety() } as GrassBladesEntry
  const release = holdGroundCover(world, state, undefined, [entry])
  assert.notEqual(state.worn, material)
  assert.ok(state.worn.graph!.nodes.length > page.nodes.length, 'the copy covers')
  assert.equal(page.nodes.length, pageGraph().nodes.length, 'the page’s graph untouched')
  state.focal = 900
  frames.forEach((step) => step())
  assert.deepEqual(state.worn.graph!.values.get(coverParameter(0, 'reach')), [
    ...coverValues(entry.variety, 900, 1).reach,
  ])
  release()
  assert.equal(state.worn, material, 'the blades gone: the page’s material again')
  assert.equal(state.cover, null)
  assert.equal(frames.length, 0, 'no image followed')
})
