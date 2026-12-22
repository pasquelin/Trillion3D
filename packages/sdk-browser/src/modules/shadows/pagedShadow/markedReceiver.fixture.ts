// The marks of a translucent or water surface against the read of the very same receiver: the shipped marking program's functions and
// the shipped blend trace's, run on one set of lights' maps (`shaderRun`). Nothing of either side is written here again: the page
// requests and the page looked up are what the two texts ask of the page table.
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { F32_SCOPE } from '../../../materials/texture/shaderRunF32.fixture.ts'
import { Mat } from '../../../materials/texture/shaderRunMatrix.fixture.ts'
import { wgslConstants } from '../../../materials/texture/shaderRule.fixture.ts'
import { pagedShadowPixelPageMarkingWgsl } from '../../../lighting/shadows/pagedShadow/markingWgsl.ts'
import { pagedShadowLayout } from '../../../lighting/shadows/pagedShadow/layout.ts'
import { directShadowWgsl } from '../../../lighting/direct/shadowWgsl.ts'
import { wgslModule } from '../../../../../math/src/wgsl/assemble.ts'

export type V3 = [number, number, number]
const LAYOUT = pagedShadowLayout({ coverMode: 'suns', fullMapCapacity: 63, sunMapCapacity: 18 })
const MARKING = [false, true].map((throttled) =>
  pagedShadowPixelPageMarkingWgsl(LAYOUT, true, true, throttled),
)
const READ = wgslModule(directShadowWgsl({ quality: 1, localShadows: true }))
const K = wgslConstants(MARKING[0]!)
const ZERO: V3 = [0, 0, 0]
const PAGES = 128

/** The first clipmap level of the sun, its count of levels, and the ids of its maps, the spot's and the point light's six faces. */
const FIRST_LEVEL = 6,
  LEVELS = 12,
  SPOT = 20,
  POINT = 30
export const LIGHT = { sun: 0, spot: 1, point: 2 } as const
const LAMP: V3 = [0.4, 3, -0.2]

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
function shared(frame: MarkedFrame) {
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
const VIEW_TO_CLIP = new Mat([1.5, 0, 0, 0, 0, 2.5, 0, 0, 0, 0, 0, 1, 0, 0, 0.1, 0])
const EYE = { shiftedEye: ZERO, viewForward: [0, 0, 1] as V3 }

/** A page of a light's map: the map's id, its mip and the page there. */
export interface MarkedPage {
  map: number
  mip: number
  page: number[]
}

/** The marks of a surface at `P`, of normal `N`, by the shipped marking: a pane's, or a water's whose receiver traces `traces`. */
export function marksOf(
  frame: MarkedFrame,
  surface: 'front' | 'water',
  P: V3,
  N: V3,
  { flags = 4, traces = 3, reads = 15, opaqueZ = 0.1 } = {},
) {
  const pages: MarkedPage[] = []
  const run = shaderRun<Record<string, (...a: unknown[]) => void>>(
    MARKING[+frame.throttled]!,
    ['pagedShadowMarkTranslucent', 'pagedShadowMarkWater'],
    {
      ...shared(frame),
      pagedShadowMarking: {
        ...EYE,
        originShiftHigh: ZERO,
        originShiftLow: ZERO,
        isOrtho: +frame.ortho,
        surfaceReads: reads,
        sunMapCount: 1,
        viewRectMin: [0, 0],
        viewSize: [1920, 1080],
        viewToClip: VIEW_TO_CLIP,
        depthFromDeviceZ: [0, 0, 0, 0],
        pageDilation: [0, 0],
      },
      pagedShadowDirectionalLightIds: [0],
      pagedShadowLightIds: [-1, SPOT, POINT],
      directLights: {
        count: 3,
        items: [0, 1, 2].map((kind) => ({
          kind,
          positionRange: [...LAMP, 40],
          directionCone: [0, -1, 0, 0],
          params: [0, 0, 0, 0],
          shape: [0, 0, 0, 0],
        })),
      },
      isSun: (l: { kind: number }) => l.kind === LIGHT.sun,
      isSpot: (l: { kind: number }) => l.kind === LIGHT.spot,
      isRect: () => false,
      localLightReaches: () => true,
      shadowSliceDistant: () => false,
      pixelCell: () => 0,
      cellSlice: () => [0, 2],
      listedLight: (_slice: unknown, index: number) => index + 1,
      frontDepth: 0.5,
      waterDepth: 0.5,
      frontFlags: [flags, 0, 0, 0],
      frontNormals: [...N, 0.3],
      waterReceivers: [...N, traces],
      textureLoad: (texture: unknown) => texture,
      worldAt: () => P,
      pagedShadowViewDepthOfDeviceZ: () => P[2],
      pagedShadowTableEntryOf: (h: { id: number }, mip: number, page: number[]) => ({
        map: h.id,
        mip,
        page: [...page],
      }),
      pagedShadowRequestPage: (page: MarkedPage) => void pages.push(page),
    },
  )
  run[surface === 'front' ? 'pagedShadowMarkTranslucent' : 'pagedShadowMarkWater']!(
    [7, 9],
    [7.5, 9.5],
    opaqueZ,
    [1, 1],
  )
  const of = (from: number, to: number) => pages.filter(({ map }) => map >= from && map < to)
  return { sun: of(0, LEVELS), spot: of(SPOT, SPOT + 1), point: of(POINT, POINT + 6), pages }
}

/** Where the shipped read of the surface at `P`, of normal `N`, starts in the map of `light`: the page it looks up — a sun's level; a
 *  local light's face, its mip left to what is mapped — and the page of the same point on another map or mip. */
export function readOf(
  frame: MarkedFrame,
  light: keyof typeof LIGHT,
  P: V3,
  N: V3,
  { traced = true, thin = false } = {},
) {
  let level = -1
  const run = shaderRun<Record<string, (...a: unknown[]) => never>>(
    READ,
    [
      'pagedShadowReceiverOf',
      'pagedShadowLightMapAt',
      'pagedShadowLightMapOn',
      'pagedShadowClipmapBasePage',
    ],
    {
      ...shared(frame),
      pagedShadowView: {
        ...EYE,
        originShiftHigh: ZERO,
        originShiftLow: ZERO,
        isOrtho: +frame.ortho,
        viewToClip: VIEW_TO_CLIP,
        inverseHalfFovTangent: frame.ortho ? 1 : 1.5,
      },
      pagedShadowClipmapPage: (h: { id: number }) => ((level = h.id), {}),
      pagedShadowClipmapTexel: () => ({ valid: false }),
    },
  )
  const receiver = traced
    ? (run.pagedShadowReceiverOf!(
        { shifted: P, info: { subsurface: thin, worldNormal: N }, screenRayWorld: 0 },
        true,
      ) as { P: V3 })
    : { P }
  const kinds = { sun: K.LIGHT_KIND_DIRECTIONAL, spot: K.LIGHT_KIND_SPOT, point: 0 }
  const map = run.pagedShadowLightMapAt!(
    {
      mapId: { sun: 0, spot: SPOT, point: POINT }[light],
      kind: kinds[light],
      shiftedPosition: LAMP,
    },
    receiver.P,
    traced ? P[2] : -1,
  ) as { valid: boolean; handle: { id: number } }
  /** The page of the read's point on the map `id`, at `mip`; none out of the map, where no light of it reaches. */
  const pageOn = (id: number, mip = 0) => {
    const on = { mapPoint: [0, 0, 0, 1] }
    run.pagedShadowLightMapOn!({ get: () => on }, { id, finestMip: 0 }, receiver.P)
    const [u, v, , w] = on.mapPoint as [number, number, number, number]
    if (Math.min(u, v) < 0 || Math.max(u, v) >= w) return undefined
    const page = run.pagedShadowClipmapBasePage!([
      Math.fround(u / w),
      Math.fround(v / w),
    ]) as number[]
    return page.map((x) => Math.min(x, PAGES - 1) >> mip)
  }
  return { valid: map.valid, map: light === 'sun' ? level : map.handle.id, pageOn }
}
