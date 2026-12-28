// The shadow pool above the test DAG, run frame by frame for `finerArrival.test.ts`: four unit pages side
// by side along x, the shipped steps in their order — the residency upload names the coarser clusters,
// their boxes are declared, the stale tells the pages under them, the carry and the keep rule say which
// are drawn again, the cull's verdict draws them and the fold keeps the mark of a page drawn behind. The
// stale's projection is replaced by an overlap along x (its own test:
// `invalidation/boxCullInvalidation.test.ts`).
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../../materials/texture/shaderRunMatrix.fixture.ts'
import { wgslConstants } from '../../../materials/texture/shaderRule.fixture.ts'
import { pagedShadowLayout } from '../../../lighting/shadows/pagedShadow/layout.ts'
import { PAGED_SHADOW_DEFAULT_MAPS } from '../../../lighting/shadows/pagedShadow/mapSettings.ts'
import { createShadowChanges } from '../../../../../sdk-core/src/scene/light/shadow/changes.ts'
import type { FollowRuntime } from '../../../lighting/shadows/casters/followChanges.ts'
import {
  createFinerBoxes,
  shadowsFollowFiner,
} from '../../../lighting/shadows/casters/finerBoxes.ts'
import { dagFixture } from '../../../geometry/selection/dag.fixture.ts'
import { packed } from '../../../geometry/dag/selection/selectionHelpers.fixture.ts'
import { dagPageUrls } from '../../../geometry/dag/pack/pack.fixture.ts'
import { createDagResidencyUpload } from '../../../geometry/dag/residencyUpload.ts'
import { pageResidency } from '../../../geometry/dag/readiness.fixture.ts'
import { pagedShadowPoolPageKernels } from './poolPagesWgsl.ts'
import { pagedShadowRenderCullWgsl } from './render/renderCullWgsl.ts'
import { pagedShadowCastBoxes } from './invalidation/castBoxes.ts'
import { castInvalidationWgsl } from './invalidation/castInvalidationWgsl.ts'
import type { PagedShadowCacheManager } from './cacheManager.ts'

const LAYOUT = pagedShadowLayout({
  coverMode: 'suns',
  fullMapCapacity: 127,
  sunMapCapacity: 35,
  occlusion: false,
})
const KERNELS = pagedShadowPoolPageKernels(LAYOUT, { stats: false })
const STALE = castInvalidationWgsl(LAYOUT)
const CULL = pagedShadowRenderCullWgsl(LAYOUT)
const K = wgslConstants(KERNELS.keepPages.code)
const C = wgslConstants(CULL)
const STALE_NAMES = [
  ...['pagedShadowStaleCasts', 'pagedShadowStaleBoxPages', 'pagedShadowAsksFiner', 'edgeScalesAt'],
  ...['pagedShadowCachesAsStatic', 'pagedShadowOffsetAllowed', 'pagedShadowMarkStale'],
]
const IDENTITY = new Mat(Array.from({ length: 16 }, (_, k) => (k % 5 ? 0 : 1)))
/** The previous frame's record of a sun's map of one mip. */
const SUN = {
  ...{ lightKind: wgslConstants(STALE).LIGHT_KIND_DIRECTIONAL, viewSlot: 0, wpoThreshold: 0 },
  ...{ originShiftHigh: [0, 0, 0], originShiftLow: [0, 0, 0], lightViewToClip: IDENTITY },
  ...{ finestMip: 0, levelsLeft: 1, useCover: false, uncached: false },
}
const SLICES = K.PAGED_SHADOW_DIRTY_SLICES
const PAGES = 4
/** Page `p` covers the middle of leaf `p`, clear of its neighbours' bounding spheres. */
const spanOf = (p: number) => [-2 + p + 0.3, -1 + p - 0.3]
const overlaps = (p: number, min: number, max: number) => min <= spanOf(p)[1] && max >= spanOf(p)[0]

interface Frame {
  /** The urls resident from this frame on. */
  resident?: string[]
  /** The largest error the maps leave: past it a cluster asks its finer group. */
  threshold?: number
  /** Deferred pages drawn again a frame (`shadowDeferredInvalidationBudget`). */
  budget?: number
  /** The pages this frame asks; every one by default. */
  asked?: number[]
  /** The pages are asked coarse. */
  coarse?: boolean
  /** The record of the pages' map. */
  map?: object
}

/** The pool and the scene; `frame` runs a frame and returns the pages it draws, by page the clusters
 *  each holds. `moving`: its object is cached as dynamic; `reaching`: the shape of `leaf1` reaches into
 *  page 2, past its coarser cluster. */
export function ground({ moving = false, reaching = false } = {}) {
  const { roots, dag } = packed(dagFixture())
  const names = dagPageUrls(dag)
  const upload = createDagResidencyUpload({ packed: dag, cold: () => {} })
  if (reaching) roots[0].pages[1].max[0] = 0.6
  const finer = createFinerBoxes()
  const rt = {
    lights: {
      store: { count: 1 },
      mobility: { cachedDynamic: () => moving, moves: () => moving },
      finer,
      changes: createShadowChanges(4),
    },
    layout: {
      selectionRoots: roots,
      placement: dag.pageIndex,
      recordOf: (page: number) => roots[0].pages[page],
    },
    run: { gpuSelection: { finer: upload.finer } },
  } as unknown as FollowRuntime
  const info = Array.from({ length: PAGES }, (_, p) => ({
    flags: 0,
    mapId: 1,
    pageAddress: [p, 0],
    mipLevel: 0,
    lastWantedStamp: 0,
  }))
  const rasterMarks = new Array<number>(PAGES * SLICES + 1).fill(0)
  const holds: string[][] = Array.from({ length: PAGES }, () => [])
  const requests = new Array<number>(PAGES).fill(0)
  let stamp = 0
  const addressed = {
    pagedShadowHandleFromId: () => ({ id: 1 }),
    pagedShadowHandleIsValid: () => true,
    pagedShadowTableEntryOf: (_h: object, _mip: number, page: number[]) => ({ tableXY: page }),
    pagedShadowTableIndex: (at: number[]) => at[0],
    pagedShadowPageInRange: () => true,
    pagedShadowPoolPageInfo: info,
  }

  /** The stale of the boxes declared, over the pages the previous frame held. */
  function stale(map: object) {
    const boxes = pagedShadowCastBoxes(
      { acceptsInvalidations: () => true } as PagedShadowCacheManager,
      rt.lights.changes,
      finer,
    )
    finer.settled()
    rt.lights.changes.settled()
    if (!boxes) return
    const words = new Uint32Array(boxes.words.buffer)
    const { pagedShadowStaleCasts } = shaderRun<{ pagedShadowStaleCasts(...a: unknown[]): void }>(
      STALE,
      STALE_NAMES,
      {
        ...wgslConstants(STALE),
        pagedShadowCast: { mapCount: 1, boxCount: boxes.count, useHzb: 0 },
        pagedShadowCastMaps: [0],
        pagedShadowCasts: [[0, 0, 0, 0], ...new Array<number[]>(4).fill([0, 0, 0, 0])],
        pagedShadowCastBoxes: Array.from({ length: boxes.count * 4 }, (_, v) => [
          ...words.subarray(v * 4, v * 4 + 4),
        ]),
        pagedShadowProjectionData: [{}],
        arrayLength: (pointer: { get: () => unknown[] }) => pointer.get().length,
        pagedShadowHandleFromId: (id: number) => ({ id }),
        pagedShadowProjectionOf: () => ({ ...SUN, ...map }),
        // The box in the map: its span along x.
        ...{ pagedShadowShiftedToClip: () => IDENTITY, pagedShadowBoxCullPoint: () => [0, 0, 0] },
        ...{ pagedShadowClipRadius: () => 1, pagedShadowIsFineCaster: () => false },
        pagedShadowBoxInView: (centre: number[], axisX: number[]) => ({
          ...{ inMapView: true, min: centre[0] - axisX[0], max: centre[0] + axisX[0] },
        }),
        pagedShadowRectPixels: (_: unknown, box: object) => box,
        pagedShadowMappedRectPages: (box: { min: number; max: number }) => {
          const under = [0, 1, 2, 3].filter((p) => overlaps(p, box.min, box.max))
          return under.length ? [under[0], 0, under[under.length - 1], 0] : [1, 0, 0, 0]
        },
        pagedShadowTouchesMappedPage: () => true,
        ...{ pagedShadowHzbRectOf: () => 0, pagedShadowHzbPageSeen: () => true },
        ...{ pagedShadowTableLevelOrigin: () => 0, pagedShadowTableIndex: (at: number[]) => at[0] },
        pagedShadowTableEntryAt: (_o: number, _m: number, tableXY: number[]) => ({ tableXY }),
        pagedShadowPageMarkWord: ({ tableXY }: { tableXY: number[] }) => requests[tableXY[0]],
        pagedShadowPageRequests: requests,
        atomicOr: (at: { get(): number; set(v: number): void }, v: number) => at.set(at.get() | v),
        // An orthographic view of one pixel a unit.
        pagedShadowViewLens: () => ({ focal: 1, near: 0, perspective: false }),
      },
    )
    for (let thread = 0; thread < boxes.count; thread++)
      pagedShadowStaleCasts([0, 0, 0], [1, 1, 1], thread)
  }

  function carry() {
    const { pagedShadowCarryPages } = shaderRun<{ pagedShadowCarryPages(i: object): void }>(
      KERNELS.carryPages.code,
      ['pagedShadowCarryPages'],
      {
        ...addressed,
        pagedShadow: { poolPages: PAGES },
        pagedShadowPm: { hasPrevFrame: 1, nextMapCount: 2 },
        pagedShadowNextMaps: [0, 1].map((nextMapId) => ({
          flags: 1,
          nextMapId,
          pageShift: [0, 0],
        })),
        pagedShadowTableCellUnpack: () => ({ tableXY: [0, 0] }),
        pagedShadowPrevPageRequestsLoad: (at: number) => requests[at],
      },
    )
    for (let x = 0; x < PAGES; x++) pagedShadowCarryPages({ x })
  }

  /** The keep rule; the pages it has drawn. A page never drawn is granted: its layers both stale. */
  function keep(budget: number, asked: number[], map: object, fine: number) {
    const marks = new Array<number>(PAGES).fill(0)
    requests.fill(0)
    for (const p of asked) requests[p] = K.PAGED_SHADOW_PAGE_WANTED | fine
    const lists = new Array<number>(4 * (PAGES + 1)).fill(0)
    const previous = [...lists]
    const { pagedShadowKeepPages } = shaderRun<{ pagedShadowKeepPages(i: object): void }>(
      KERNELS.keepPages.code,
      ['pagedShadowKeepPages'],
      {
        ...addressed,
        pagedShadow: {
          poolPages: PAGES,
          frameStamp: stamp,
          pageKeepFrames: 1000,
          deferredBudget: budget,
        },
        pagedShadowPm: { hasPrevFrame: 1, lruAllocation: 0, skipDynamicInvalidation: 0 },
        pagedShadowFreePages: lists,
        pagedShadowPrevFreePages: previous,
        pagedShadowRasterMarks: rasterMarks,
        atomicAdd: (at: { get(): number; set(v: number): void }, v: number) => {
          const old = at.get()
          at.set(old + v)
          return old
        },
        pagedShadowPageMarkIndex: (at: number[]) => at[0],
        pagedShadowPageRequestsLoad: (at: number) => requests[at],
        pagedShadowProjectionOf: () => ({ lightUnseen: false, ...map }),
        pagedShadowPageMarksStore: (at: number, value: number) => void (marks[at] = value),
        pagedShadowPageTableStore: () => {},
        pagedShadowPackTableEntry: () => 0,
        pagedShadowPoolPageOf: () => 0,
        pagedShadowCount: () => {},
      },
    )
    for (let x = 0; x < PAGES; x++) pagedShadowKeepPages({ x })
    for (const p of asked)
      if (info[p].flags === 0) {
        info[p].flags = marks[p] = K.PAGED_SHADOW_PAGE_WANTED | fine | K.PAGED_SHADOW_PAGE_ANY_STALE
        info[p].lastWantedStamp = stamp
      }
    return asked.filter((p) => (marks[p] & K.PAGED_SHADOW_PAGE_STATIC_STALE) !== 0)
  }

  /** The pages `drawn` drawn from the clusters the cull's verdict names, their marks folded. */
  function raster(drawn: number[], threshold: number) {
    const { pagedShadowRenderLodAt } = shaderRun<{
      pagedShadowRenderLodAt(cand: object, own: number, parent: number, focal: number): number
    }>(CULL, ['pagedShadowRenderLodAt', 'drawsCompared'], {
      ...C,
      pagedShadowRenderErrorShows: (_s: number, error: number) => error > 0 && error >= threshold,
    })
    const marks = PAGED_SHADOW_DEFAULT_MAPS.shadows.shadowInvalidateOnLodDelta
    for (const p of drawn) {
      holds[p] = []
      roots[0].pages.forEach((rec, page) => {
        if (!upload.isReady(page) || !overlaps(p, rec.min[0], rec.max[0])) return
        const verdict = pagedShadowRenderLodAt(
          {
            errors: [rec.lodError ?? 0, rec.parentError ?? -1],
            flags: upload.isChildReady(page) ? C.PAGED_SHADOW_RENDER_CAND_CHILD_RESIDENT : 0,
          },
          1,
          1,
          1,
        )
        if (verdict === C.PAGED_SHADOW_RENDER_LOD_NOT_DRAWN) return
        holds[p].push(names[page])
        rasterMarks[PAGES + p] = 1
        if (marks && verdict === C.PAGED_SHADOW_RENDER_LOD_BEHIND) rasterMarks[5 * PAGES + p] = 1
      })
    }
    const { pagedShadowFoldRasterMarks } = shaderRun<{
      pagedShadowFoldRasterMarks(i: object): void
    }>(KERNELS.foldRasterMarks.code, ['pagedShadowFoldRasterMarks', 'pmFoldRasterMarks'], {
      pagedShadow: { poolPages: PAGES },
      pagedShadowPoolPageInfo: info,
      pagedShadowRasterMarksLoad: (at: number) => rasterMarks[at],
      pagedShadowRasterMarksStore: (at: number, value: number) => void (rasterMarks[at] = value),
    })
    for (let x = 0; x < PAGES; x++) pagedShadowFoldRasterMarks({ x })
  }

  let threshold = 0
  return {
    holds,
    /** A change of the world over the box. */
    changed: rt.lights.changes.worldChanged,
    frame({ resident, budget = -1, asked = [0, 1, 2, 3], map = {}, ...f }: Frame = {}) {
      stamp++
      threshold = f.threshold ?? threshold
      rasterMarks[PAGES * SLICES] = 0
      if (resident)
        upload(pageResidency(Uint32Array.from(names, (url) => (resident.includes(url) ? 1 : 0))))
      shadowsFollowFiner(rt, threshold)
      stale(map)
      carry()
      const drawn = keep(budget, asked, map, f.coarse ? 0 : K.PAGED_SHADOW_PAGE_FINE)
      raster(drawn, threshold)
      return drawn
    },
  }
}
