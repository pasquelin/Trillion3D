// The occlusion tests' cull shader and the scene its pyramid and tables are read from.
import { wgslConstants } from '../../../../materials/texture/shaderRule.fixture.ts'
import { pagedShadowRenderCullWgsl } from '../render/renderCullWgsl.ts'
import { SUNS_LAYOUT } from '../../../../lighting/shadows/pagedShadow/layout.fixture.ts'

const LAYOUT = SUNS_LAYOUT
export const CULL = pagedShadowRenderCullWgsl(LAYOUT)

/** The clip box of a rect of mip pixels [x0, x1] × [y0, y1] of a 16 384-pixel map, its nearest depth
 *  `depth`, as the box cull gives it: a quarter pixel inside each edge, so no rounding moves it. */
export const clipBox = (x0: number, y0: number, x1: number, y1: number, depth: number) => {
  const size = 16384
  const x = (p: number) => (p / size) * 2 - 1
  const y = (p: number) => 1 - (p / size) * 2
  return {
    clipLow: [x(x0 + 0.25), y(y1 + 0.75), depth - 0.1],
    clipHigh: [x(x1 + 0.75), y(y0 + 0.25), depth],
    pastFar: false,
    pastNear: false,
    inMapView: true,
    inDepth: true,
  }
}

/** A map whose table lies at the origin, page (3, 5) of its mip 0 at pool page (2, 1) with its
 *  dynamic layer stale, page (4, 5) mapped at a coarser mip only, page (3, 6) at (5, 1) with no stale
 *  layer; the pyramid 0.5 deep over pool page (2, 1) and 0.2 over (5, 1); every stale rect the
 *  whole mip. The tables and pyramid the cull's occlusion group binds, by load. */
export function occlusionScene() {
  const C = wgslConstants(CULL)
  const entry = (x: number, y: number) => (0x80000000 | (y << 10) | x) >>> 0
  const table = new Map([
    ['3,5', entry(2, 1)],
    ['4,5', (0x80000000 | (1 << 20)) >>> 0],
    ['3,6', entry(5, 1)],
  ])
  const marks = new Map([
    ['3,5', C.PAGED_SHADOW_PAGE_WANTED | C.PAGED_SHADOW_PAGE_DYNAMIC_STALE],
    ['4,5', C.PAGED_SHADOW_PAGE_WANTED | C.PAGED_SHADOW_PAGE_DYNAMIC_STALE],
    ['3,6', C.PAGED_SHADOW_PAGE_WANTED],
  ])
  const word = (m: Map<string, number>) => ({
    load: (at: number[]) => [m.get(`${at[0]},${at[1]}`) ?? 0],
  })
  const pyramidDepth = (x: number, y: number, level: number) => {
    const side = 64 >> level
    const px = Math.floor(x / side),
      py = Math.floor(y / side)
    return px === 2 && py === 1 ? 0.5 : px === 5 && py === 1 ? 0.2 : 0
  }
  return {
    pagedShadow: { hzbStaticLayer: 0 },
    occlusionTable: word(table),
    occlusionMarks: word(marks),
    occlusionRects: { load: () => [0, 0, 127, 127] },
    occlusionPyramid: {},
    textureLoad: (
      texture: { load?: (at: number[]) => number[] },
      at: number[],
      layer: number,
      level?: number,
    ) => (texture.load ? texture.load(at) : [pyramidDepth(at[0], at[1], level!)]),
  }
}
