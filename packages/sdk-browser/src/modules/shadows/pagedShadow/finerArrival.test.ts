// A shadow page drawn from a cluster whose finer group was missing is drawn again once that group
// comes in, once, and no other page is (#1728): the ground's coarse clusters, higher than the ground then
// shown, left dark patches on it for good. The shipped steps run in their order over a pool of four
// pages above the test DAG, four unit pages side by side along x: the residency upload names the coarser
// clusters, their boxes are declared, the stale tells the pages under them, the carry and the keep rule
// say which are drawn again, the cull's verdict draws them and the fold keeps the mark of a page
// drawn behind. The stale's page walk is replaced by an overlap along x (its own test:
// `invalidation/boxCullInvalidation.test.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { wgslConstants } from '../../../materials/texture/shaderRule.fixture.ts'
import { pagedShadowLayout } from '../../../lighting/shadows/pagedShadow/layout.ts'
import { PAGED_SHADOW_DEFAULT_MAPS } from '../../../lighting/shadows/pagedShadow/mapSettings.ts'
import { createShadowChanges } from '../../../../../sdk-core/src/scene/light/shadow/changes.ts'
import {
  shadowsFollowFiner,
  type FollowRuntime,
} from '../../../lighting/shadows/casters/followChanges.ts'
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
const { PAGED_SHADOW_BOX_FINER } = wgslConstants(STALE)
const SLICES = K.PAGED_SHADOW_DIRTY_SLICES
const PAGES = 4
/** Page `p` covers the middle of leaf `p`, clear of its neighbours' bounding spheres. */
const spanOf = (p: number) => [-2 + p + 0.3, -1 + p - 0.3]
const overlaps = (p: number, min: number, max: number) => min <= spanOf(p)[1] && max >= spanOf(p)[0]

const bitsOf = (x: number) => new Uint32Array(new Float32Array([x]).buffer)[0]

interface Frame {
  /** The urls resident from this frame on. */
  resident?: string[]
  /** The largest error the maps leave: past it a cluster asks its finer group. */
  threshold?: number
  /** Deferred pages drawn again a frame (`shadowDeferredInvalidationBudget`). */
  budget?: number
  /** The pages this frame asks; every one by default. */
  asked?: number[]
  /** The record of the pages' map. */
  map?: object
}

/** The pool and the scene; `frame` runs a frame and returns the pages it draws, by page the clusters
 *  each holds. */
function ground() {
  const { roots, dag } = packed(dagFixture())
  const names = dagPageUrls(dag)
  const upload = createDagResidencyUpload({ packed: dag, cold: () => {} })
  const finer = createShadowChanges(64)
  const rt = {
    lights: {
      store: { count: 1 },
      mobility: { cachedDynamic: () => false },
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
  function stale() {
    const boxes = pagedShadowCastBoxes(
      { acceptsInvalidations: () => true } as PagedShadowCacheManager,
      rt.lights.changes,
      finer,
    )
    finer.settled()
    if (!boxes) return
    const words = new Uint32Array(boxes.words.buffer)
    const { pagedShadowStaleCasts } = shaderRun<{ pagedShadowStaleCasts(...a: unknown[]): void }>(
      STALE,
      ['pagedShadowStaleCasts'],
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
        pagedShadowProjectionOf: () => ({}),
        pagedShadowStaleBoxPages: (
          _: unknown,
          box: { centre: number[]; axisX: number[]; flags: number },
        ) => {
          const bit =
            box.flags & PAGED_SHADOW_BOX_FINER
              ? K.PAGED_SHADOW_META_FINER
              : K.PAGED_SHADOW_META_STATIC_STALE
          for (let p = 0; p < PAGES; p++)
            if (overlaps(p, box.centre[0] - box.axisX[0], box.centre[0] + box.axisX[0]))
              requests[p] |= bit
        },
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
  function keep(budget: number, asked: number[], map: object) {
    const marks = new Array<number>(PAGES).fill(0)
    requests.fill(0)
    for (const p of asked) requests[p] = K.PAGED_SHADOW_PAGE_WANTED | K.PAGED_SHADOW_PAGE_FINE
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
        info[p].flags = marks[p] =
          K.PAGED_SHADOW_PAGE_WANTED | K.PAGED_SHADOW_PAGE_FINE | K.PAGED_SHADOW_PAGE_ANY_STALE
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
      pagedShadowRenderErrorShows: (_s: number, error: number) => error > threshold,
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
    finer,
    frame({ resident, budget = -1, asked = [0, 1, 2, 3], map = {}, ...f }: Frame = {}) {
      stamp++
      threshold = f.threshold ?? threshold
      rasterMarks[PAGES * SLICES] = 0
      if (resident)
        upload(pageResidency(Uint32Array.from(names, (url) => (resident.includes(url) ? 1 : 0))))
      shadowsFollowFiner(rt)
      stale()
      carry()
      const drawn = keep(budget, asked, map)
      raster(drawn, threshold)
      return drawn
    },
  }
}

const MIDS = ['root', 'mid-left', 'mid-right'],
  LEFT = [...MIDS, 'leaf0', 'leaf1'],
  EVERY = [...LEFT, 'leaf2', 'leaf3']
const FINEST = [['leaf0'], ['leaf1'], ['leaf2'], ['leaf3']]

test('the pages drawn from a coarse level are drawn again as the finer one lands, and show it', () => {
  const g = ground()
  assert.deepEqual(g.frame({ resident: ['root'] }), [0, 1, 2, 3], 'the first image')
  assert.deepEqual(g.holds, [['root'], ['root'], ['root'], ['root']])
  assert.deepEqual(g.frame({ resident: EVERY }), [0, 1, 2, 3], 'each page once')
  assert.deepEqual(g.holds, FINEST, 'what a forced redraw would hold')
  for (let k = 0; k < 5; k++) assert.deepEqual(g.frame(), [], 'the load over, nothing is drawn')
})

test('an arrival draws again the pages it touches alone, once; a wait draws none', () => {
  const g = ground()
  g.frame({ resident: MIDS })
  for (let k = 0; k < 3; k++) assert.deepEqual(g.frame(), [], 'waiting draws nothing')
  assert.deepEqual(g.frame({ resident: LEFT }), [0, 1], 'the left side alone')
  assert.deepEqual(g.frame(), [], 'once')
  assert.deepEqual(g.frame({ resident: EVERY }), [2, 3])
  assert.deepEqual(g.frame(), [])
  assert.deepEqual(g.holds, FINEST)
})

test('a level the maps do not ask draws nothing again', () => {
  const g = ground()
  g.frame({ resident: MIDS, threshold: 0.1 })
  assert.deepEqual(g.holds[0], ['mid-left'], 'within the maps’ threshold')
  assert.deepEqual(g.frame({ resident: EVERY }), [])
  assert.deepEqual(g.frame(), [])
})

test('a page nobody asks as the level lands is drawn from it when it is asked again', () => {
  const g = ground()
  g.frame({ resident: MIDS })
  assert.deepEqual(g.frame({ resident: EVERY, asked: [0, 1] }), [0, 1])
  assert.deepEqual(g.frame(), [2, 3])
  assert.deepEqual(g.holds, FINEST)
})

test('over the budget of a frame the pages wait for the next ones, each drawn once', () => {
  const g = ground()
  g.frame({ resident: MIDS })
  const frames = [
    g.frame({ resident: EVERY, budget: 3 }),
    g.frame({ budget: 3 }),
    g.frame({ budget: 3 }),
  ]
  assert.deepEqual(frames, [[0, 1, 2], [3], []])
  assert.deepEqual(g.holds, FINEST)
})

test('a coarse page that keeps its dynamic layer is cured too; a distant light’s one page is left to its turn', () => {
  const coarse = ground()
  const map = { coarseDynamicCached: true }
  coarse.frame({ resident: MIDS, map })
  assert.deepEqual(coarse.frame({ resident: EVERY, map }), [0, 1, 2, 3])
  const distant = ground()
  distant.frame({ resident: MIDS, map: { distant: true } })
  assert.deepEqual(distant.frame({ resident: EVERY, map: { distant: true } }), [])
})
