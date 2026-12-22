// The set of lights' maps the marks and the reads of a receiver are run on (`markedReceiver.fixture.ts`): a sun's clipmap, a spot's map and a
// point light's six faces, the frame both sides read and the scope they share, with the shipped text of the stage that marks the layers.
import { F32_SCOPE } from '../../../materials/texture/shaderRunF32.fixture.ts'
import { Mat } from '../../../materials/texture/shaderRunMatrix.fixture.ts'
import { wgslConstants } from '../../../materials/texture/shaderRule.fixture.ts'
import '../../../materials/graph/compilerHeld.fixture.ts'
import { compiledProgram } from '../../../materials/graph/compiledProgram.fixture.ts'
import { NO_WPO } from '../../../materials/graph/wpoProgram.ts'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import { layerMarksShader } from './layerMarks/layerMarksWgsl.ts'
import { pagedShadowLayout } from '../../../lighting/shadows/pagedShadow/layout.ts'
import type { TranslucentShadow } from '../../../lighting/direct/shadowWgsl.ts'

export type V3 = [number, number, number]
const LAYOUT = pagedShadowLayout({ coverMode: 'suns', fullMapCapacity: 63, sunMapCapacity: 18 })
/** The project's reads: every kind of light traced, or each surface's own word on a project that samples. */
export const TRACES: TranslucentShadow = { quality: 1, localShadows: true }
export const ASKED: TranslucentShadow = {
  quality: 0,
  localShadows: false,
  materials: { directionalTrace: true, localTrace: true, local: true },
}
const waterGraph = material.graph('surface')
waterGraph.output('scatteringCoefficients', waterGraph.constant(0.01, 0.02, 0.03))
const WATER = [compiledProgram({ graph: waterGraph, transparent: true })]
const texts = new Map<string, string>()
/** The layers' mark stage of a scene whose surfaces read their shadows as `translucentShadow`, with a water's graph or none. */
export function layerMarksText(
  translucentShadow: TranslucentShadow,
  { water = false, throttled = false } = {},
) {
  const key = JSON.stringify([translucentShadow, water, throttled])
  let text = texts.get(key)
  if (!text) {
    const source = { translucentShadow, graphs: water ? WATER : [], offsets: NO_WPO }
    texts.set(key, (text = layerMarksShader(source, LAYOUT, throttled)))
  }
  return text
}
export const K = wgslConstants(layerMarksText(TRACES))
export const ZERO: V3 = [0, 0, 0]
export const PAGES = 128

/** The first clipmap level of the sun, its count of levels, and the ids of its maps, the spot's and the point light's six faces. */
const FIRST_LEVEL = 6
export const LEVELS = 12,
  SPOT = 20,
  POINT = 30
export const LIGHT = { sun: 0, spot: 1, point: 2 } as const
export const LAMP: V3 = [0.4, 3, -0.2]

/** A perspective map looking along `forward` from `LAMP`: x and y over the depth along it, to a UV. */
function lampMap(right: V3, up: V3, forward: V3, near = 0.05) {
  const row = (axis: V3, scale: number, at = 0) => [
    ...axis.map((x) => x * scale),
    -axis.reduce((sum, x, k) => sum + x * LAMP[k]!, 0) * scale + at,
  ]
  const half = row(forward, 0.5),
    u = row(right, 0.5).map((x, k) => x + half[k]!),
    v = row(up, 0.5).map((x, k) => x + half[k]!)
  const rows = [u, v, [0, 0, 0, near], row(forward, 1)]
  return new Mat([0, 1, 2, 3].flatMap((c) => rows.map((r) => Math.fround(r[c]!))))
}
const FACES: [V3, V3, V3][] = [
  [
    [0, 0, -1],
    [0, 1, 0],
    [1, 0, 0],
  ],
  [
    [0, 0, 1],
    [0, 1, 0],
    [-1, 0, 0],
  ],
  [
    [1, 0, 0],
    [0, 0, -1],
    [0, 1, 0],
  ],
  [
    [1, 0, 0],
    [0, 0, 1],
    [0, -1, 0],
  ],
  [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  [
    [-1, 0, 0],
    [0, 1, 0],
    [0, 0, -1],
  ],
]

/** The frame both sides read: the depth of field's bias of a view depth, the pool's pressure, each clipmap map's own bias. */
export interface MarkedFrame {
  dof: (depth: number) => number
  pressure: number
  throttled: boolean
  levelBias: (index: number) => number
  ortho: boolean
}

function mapsOf(frame: MarkedFrame) {
  const clip = new Mat([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0.05, 0])
  return ({ id }: { id: number }) => {
    const common = {
      handle: { id, finestMip: 0 },
      originShiftHigh: ZERO,
      originShiftLow: ZERO,
      finestMip: 0,
      tableOrigin: 0,
      useCover: false,
      firstPerson: false,
      lightViewToClip: clip,
    }
    if (id < LEVELS) {
      // A level is a square of 2^(level + 2) cm around the clipmap's origin, the light straight down.
      const width = 2 ** (FIRST_LEVEL + id + 2) / 100
      return {
        ...common,
        lightKind: 1,
        mapLevel: FIRST_LEVEL + id,
        levelsLeft: LEVELS - id,
        levelBias: frame.levelBias(id),
        clipmapOrigin: ZERO,
        shiftedToMapUv: new Mat([
          1 / width,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          1 / width,
          0,
          0,
          0.5,
          0.5,
          0.5,
          1,
        ]),
      }
    }
    const [right, up, forward] = FACES[id < POINT ? 3 : id - POINT]!
    return { ...common, levelBias: 0, shiftedToMapUv: lampMap(right, up, forward) }
  }
}

/** The scope both sides share: the maps, the uniforms, and a page table that tells what it is asked. */
export function shared(frame: MarkedFrame) {
  const maps = mapsOf(frame)
  return {
    ...F32_SCOPE,
    ...K,
    pagedShadow: {
      pressureBias: frame.pressure,
      normalBias: 0.5,
      mipModeLocal: 0,
    },
    pagedShadowProjectionOf: maps,
    pagedShadowProjectionData: Array.from({ length: POINT + 6 }, (_, id) => maps({ id })),
    pagedShadowDofResolutionBias: frame.dof,
  }
}

/** The view, looking down +z from the origin, or along it orthographic. */
export const VIEW_TO_CLIP = new Mat([1.5, 0, 0, 0, 0, 2.5, 0, 0, 0, 0, 0, 1, 0, 0, 0.1, 0])
export const EYE = { shiftedEye: ZERO, viewForward: [0, 0, 1] as V3 }
