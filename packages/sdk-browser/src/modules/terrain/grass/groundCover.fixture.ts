// What the ground cover's tests share (`groundCover.test.ts` and its siblings): a blade's mean colour,
// a meadow's ground, a covered graph computed as the program does, a world that runs its steps.
import '../../../materials/graph/compilerHeld.fixture.ts'
import assert from 'node:assert/strict'
import { MaterialGraph } from '../../../../../sdk-core/src/world/material/graph/api.ts'
import { outputMasks } from '../../../../../sdk-core/src/world/material/graph/nodeSpecs.ts'
import type { Pin } from '../../../../../sdk-core/src/world/material/graph/graph.ts'
import { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { World } from '../../../session/world/world.ts'
import { followCover } from '../component.ts'
import { blendLayers } from '../layerBlend.ts'
import { terrainState, type TerrainState } from '../state.ts'
import type { GrassBladesEntry } from './bladesStore.ts'
import { bladeColour, bladeLeafArea, bladeOcclusion, type BladeDrawValues } from './blades/blade.ts'
import { hillsTerrain } from './blades/groundClipmap.fixture.ts'
import {
  GROUND_CLIPMAP_LEVELS,
  GROUND_CLIPMAP_SIDE as SIDE,
  GROUND_RANGE_SIDE,
} from './blades/groundClipmapWgsl.ts'
import { type GroundRead } from './blades/seed.ts'
import { variety } from './blades/seed.fixture.ts'
import { COVER_HEIGHT, coverValues, GRAIN_BIAS } from './groundCover.ts'

export const near = (a: number, b: number, tolerance = 1e-9) => Math.abs(a - b) <= tolerance

/** A blade's colour as the raster draws it (`bladeColour`), its tone the mean, its dryness the
 *  variety's, over `tint` — the ground drawn at its root —, at `COVER_HEIGHT`, shaded at weight
 *  `w`. */
export function bladeMean(
  blades: ReturnType<typeof variety>,
  tint: readonly number[],
  w: number,
  t = COVER_HEIGHT,
) {
  const draw = { ...blades.blades, leafArea: bladeLeafArea(blades) } as unknown as BladeDrawValues
  return bladeColour(
    draw,
    { height: 0, yaw: 0, width: 0, dry: blades.blades.dryness, tone: 0.5 },
    [...tint, 0],
    t,
    bladeOcclusion(draw, t, w),
  )
}

/** A flat ground the layer weighs 1 on everywhere, about `(x, z)` (`seedDensity.test.ts`), its
 *  height layer weighing `tall` 255ths. */
export function meadowAround(x: number, z: number, tall = 255): GroundRead {
  const texels = GROUND_CLIPMAP_LEVELS * SIDE * SIDE,
    words = new Uint8Array(4 * texels)
  for (let t = 0; t < texels; t++) words.set([255, 0, 255, tall], 4 * t)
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

/** The focal length of a 1080-line view of 70° (`d0` some 60 m at the default density). */
export const FOCAL = 540 / Math.tan((35 * Math.PI) / 180)

/** The cover's values of the default variety. */
export const DEFAULT_VALUES = coverValues(variety(), 1)

/** A pixel a covered graph is computed at: the terrain's weights there, the page's texture at the
 *  pixel's footprint (`texel`) and `GRAIN_BIAS` levels coarser (`coarse`), the eye, the point, its
 *  normal, the view's focal length. */
export type At = {
  weights: number[]
  texel?: number[]
  coarse?: number[]
  eye: number[]
  world: number[]
  normal: number[]
  focal: number
}

/** The value of `pin` in `g` at a pixel: its node computed as the program does, for the kinds a
 *  covered graph holds. */
export function evaluate(g: MaterialGraph, pin: Pin, at: At): number[] {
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
    case 'scalarParameter': {
      const held = g.values.get(p.name as string) as number | undefined
      value = [held ?? (p.value as number)]
      break
    }
    case 'textureSample':
      // The terrain's weights, read through their parameter; the page's own texture, at its level.
      value = node.inputs.texture
        ? at.weights
        : p.mipMode === 'bias' && p.constMip === GRAIN_BIAS
          ? at.coarse!
          : at.texel!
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
    case 'viewFocal':
      value = [at.focal]
      break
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
    case 'appendVector':
      value = [...a(), ...b()]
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
        log: Math.log,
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
export function pageGraph() {
  const g = new MaterialGraph('surface')
  const layers = [{ name: 'soil' }, { name: 'grass' }]
  g.output(
    'baseColor',
    blendLayers(g, layers, [g.constant(0.35, 0.25, 0.15), g.constant(0.1, 0.3, 0.05)]),
  )
  g.output('roughness', g.constant(0.9))
  return g
}

export const reads = (g: MaterialGraph) => g.nodes.filter((n) => n.kind === 'textureSample').length

/** A world that runs its steps when asked, and counts what asks it to draw again. */
export function standIn() {
  const steps: (() => void)[] = []
  let asked = 0
  const world = {
    beforeFrame: (step: () => void) => (
      steps.push(step),
      () => void steps.splice(steps.indexOf(step), 1)
    ),
    invalidate: () => void asked++,
  } as unknown as World
  return {
    world,
    steps,
    asked: () => asked,
    /** An image: its steps, then the terrain's dressing (`followCover`, its frame). */
    image(state: TerrainState) {
      for (const step of [...steps]) step()
      followCover(state)
    },
  }
}

/** A terrain's state wearing `material`, and a variety of blades on its layer 1. */
export function covered(material: Material) {
  const state = terrainState(hillsTerrain(), {} as Object3D, material, () => undefined)
  const entry = { layer: 1, variety: variety() } as GrassBladesEntry
  return { state, entry }
}
