// The marks of a blended or water surface against the read of the very same receiver: the shipped stage that marks the layers
// (`fsLayerMarks`), whole, and the shipped blend trace's functions, run on one set of lights' maps (`shaderRun`). Nothing of either side
// is written here again: the page requests and the page looked up are what the two texts ask of the page table.
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { TRANSLUCENT_SHADOW_FLAG_SHIFT } from '../../../materials/surface/surfaceModelWord.ts'
import { directShadowWgsl, type TranslucentShadow } from '../../../lighting/direct/shadowWgsl.ts'
import { GRAPH_FLAG } from '../../../blend/graphWgsl.ts'
import { wgslModule } from '../../../../../math/src/wgsl/assemble.ts'
import {
  EYE,
  K,
  LAMP,
  LEVELS,
  LIGHT,
  PAGES,
  POINT,
  SPOT,
  TRACES,
  VIEW_TO_CLIP,
  ZERO,
  layerMarksText,
  shared,
  type MarkedFrame,
  type V3,
} from './markedMaps.fixture.ts'

const READ = wgslModule(directShadowWgsl({ quality: 1, localShadows: true }))

/** A page of a light's map: the map's id, its mip and the page there. */
export interface MarkedPage {
  map: number
  mip: number
  page: number[]
}

/** A fragment: its surface's kind, its item's flags and word of shadow reads (local, its trace, the suns' trace), its thinness, its
 *  cutout and the base map's alpha, its depth over the opaque one, its pixel, the water's sun projected. */
export interface MarkedSurface {
  water?: boolean
  shadow?: TranslucentShadow
  flags?: number
  marks?: number
  subsurface?: V3
  thin?: boolean
  cutout?: number
  alpha?: number
  opaqueZ?: number
  cell?: [number, number]
  sunProjected?: boolean
  /** The screen derivatives of the first map coordinate from a cell to the next: the shipped `blendGrads` is run, not stood for. */
  derivatives?: { x: number[]; y: number[] }
}
/** The marks of the fragment of a surface at `P`, of shading normal `N`, by the shipped stage. */
export function marksOf(frame: MarkedFrame, P: V3, N: V3, surface: MarkedSurface = {}) {
  const { water = false, shadow = TRACES, flags = 1, marks = 0, alpha = 1 } = surface
  const pages: MarkedPage[] = []
  const reads = { base: 0, material: 0 }
  /** The pixels the opaque depth was read at, and those the local lights' cell was sought at. */
  const depths: number[][] = [],
    cells: number[][] = [],
    sides: number[] = [],
    grads: { gradX: number[]; gradY: number[] }[] = []
  const run = shaderRun<{ fsLayerMarks: (input: object, front: boolean) => void }>(
    layerMarksText(shadow, { water, throttled: frame.throttled }),
    ['fsLayerMarks'],
    {
      ...shared(frame),
      pagedShadowMarking: {
        ...EYE,
        originShiftHigh: ZERO,
        originShiftLow: ZERO,
        isOrtho: +frame.ortho,
        waterSunProjected: +!!surface.sunProjected,
        sunMapCount: 1,
        viewRectMin: [5, 7],
        viewSize: [1920, 1080],
        markStride: [3, 2],
        viewToClip: VIEW_TO_CLIP,
        depthFromDeviceZ: [0, 0, 0, 0],
        pageDilation: [0, 0],
      },
      pagedShadowSunId: () => 0,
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
      pixelCell: (pixel: number[]) => (cells.push([...pixel]), 0),
      cellSlice: () => [0, 2],
      listedLight: (_slice: unknown, index: number) => index + 1,
      layerSceneDepth: 0,
      textureLoad: (_: unknown, pixel: number[]) => (
        depths.push([...pixel]),
        surface.opaqueZ ?? 0.1
      ),
      pagedShadowMarginSide: (index: number) => (sides.push(index), [0, 0]),
      ...(surface.derivatives
        ? {
            dpdx: () => surface.derivatives!.x,
            dpdy: () => surface.derivatives!.y,
            extractBits: () => 0,
          }
        : { blendGrads: () => ({ graph: { flags: water ? GRAPH_FLAG.water : 0 } }) }),
      blendGraphFlags: (own: number) => own,
      materialAt: () => ({ transmission: +!!surface.thin }),
      blendBase: () => (reads.base++, [1, 1, 1, alpha]),
      blendKeeps: (input: { alphaAo: number[] }, base: number[]) => base[3]! >= input.alphaAo[0]!,
      lineDash: () => true,
      blendSurface: (_in: unknown, _front: unknown, g: (typeof grads)[number]) => (
        grads.push(g),
        reads.material++,
        { N, subsurface: surface.subsurface ?? ZERO }
      ),
      pagedShadowViewDepthOfDeviceZ: () => P[2],
      pagedShadowTableEntryOf: (h: { id: number }, mip: number, page: number[]) => ({
        map: h.id,
        mip,
        page: [...page],
      }),
      pagedShadowRequestPage: (page: MarkedPage) => void pages.push(page),
    },
  )
  run.fsLayerMarks(
    {
      position: [...(surface.cell ?? [4, 5]).map((x) => x + 0.5), 0.5, 1],
      ids: [0, flags | (marks << TRANSLUCENT_SHADOW_FLAG_SHIFT)],
      words: [0, 0, 0],
      alphaAo: [surface.cutout ?? 0, 1, 0, 0],
      uv: [0, 0, 0, 0],
      view: P,
      normal: [...N, 0],
    },
    true,
  )
  const of = (from: number, to: number) => pages.filter(({ map }) => map >= from && map < to)
  return {
    sun: of(0, LEVELS),
    spot: of(SPOT, SPOT + 1),
    point: of(POINT, POINT + 6),
    pages,
    reads,
    depths,
    cells,
    sides,
    grads,
  }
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
