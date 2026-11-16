import { createMarkedList } from '../../../../math/src/sequence/markedList.ts'
import type { SurfaceAtlasSettings } from '../../contracts/surfaceAtlasOptions.ts'
import { createImprintSharing, type ImprintSharing } from './imprintSharing.ts'
import type { Imprint, MeshImprints, MeshImprintsInstance } from './imprintTypes.ts'
import { createEyeTravel, type EyeTravel } from './eyeTravel.ts'
import { createKeyedHeap, type KeyedHeap } from './keyedHeap.ts'
import { createPageAllocator, type PageAllocator } from './pageAllocator.ts'
import { createCulling, type PlacementCulling } from './placementTable.ts'
import { createLaw, type MeshImprintsLaw } from './planMemo.ts'
import { createSpanArray, type SpanArray } from './spanArray.ts'

/**
 * THE STATE OF THE SURFACE ATLAS on the CPU: the imprints of the scene, the page table that says where
 * in the atlas each imprint's pages are, who holds each pool page, and the lists the passes of an
 * image keep (`update.ts`).
 *
 * The page table is an array of PAGES, each a virtual page of one mip of one imprint. A page is MAPPED
 * when it holds a pool page — or a part of one — of the atlas. A page that is not mapped
 * reads the page of the next coarser mip of its imprint that holds what it should show (`samplePage`),
 * so that a read of a finer level never finds nothing as long as the coarsest level is in the atlas.
 */

/** One virtual page of an imprint's mip. */
export interface Page {
  /** The imprint it belongs to, and its level. */
  imprint: number
  resLevel: number
  /** The pool page, -1 while it holds none, and the rectangle of the atlas it holds, in texels. */
  physX: number
  physY: number
  minX: number
  minY: number
  maxX: number
  maxY: number
  /** Whether it is mapped for a capture that was not made yet: the texels it holds are another page's
   *  until the image that draws them is shaded (`confirmPages`). A read finds none there, and goes on
   *  to the next coarser page; a page captured again is not pending, it keeps its own. */
  pending: boolean
  /** The page a read of this one reads: itself while it is mapped and captured, else the next coarser
   *  one that is — with the position of its rectangle in the atlas in units of the least resolution
   *  and the level of each of its axes. None (zeros) while no page of its imprint reads. */
  samplePage: number
  sampleBiasX: number
  sampleBiasY: number
  sampleResLevelX: number
  sampleResLevelY: number
  /** The part of the imprint it covers, in the imprint's UV: `x0, y0, x1, y1`, widened by half a texel on
   *  each side it shares with a neighbour. */
  uvX0: number
  uvY0: number
  uvX1: number
  uvY1: number
  /** The size of the part of a pool page it takes, -1 if it takes a whole one. */
  subWidth: number
  subHeight: number
}

/** A page of the page table, not mapped. */
export const newPage = (): Page => ({
  imprint: -1,
  resLevel: 0,
  physX: -1,
  physY: -1,
  minX: 0,
  minY: 0,
  maxX: 0,
  maxY: 0,
  pending: false,
  samplePage: 0,
  sampleBiasX: 0,
  sampleBiasY: 0,
  sampleResLevelX: 0,
  sampleResLevelY: 0,
  uvX0: 0,
  uvY0: 0,
  uvX1: 0,
  uvY1: 0,
  subWidth: -1,
  subHeight: -1,
})

/** Whether the page holds a pool page, or a part of one. */
export const isMapped = (page: Page) => page.physX >= 0 && page.physY >= 0

/** Whether the page takes a part of a pool page. */
export const isSubAllocation = (page: Page) => page.subWidth >= 0 || page.subHeight >= 0

/** A request for an imprint's pages: the whole of its coarsest mip, kept locked, or one page of a finer
 *  mip. */
export interface SurfaceRequest {
  readonly imprint: number
  /** The level asked for. */
  readonly resLevel: number
  /** The page of that mip asked for; `LOCKED_MIP` for the whole mip. */
  readonly localPage: number
  /** The bin of its distance from the eye (`distanceBin`): the nearer ones are served first. */
  readonly bin: number
}

/** The `localPage` of a request for the whole coarsest mip. */
export const LOCKED_MIP = 0xffff

/** Whether `request` asks for the whole coarsest mip of its imprint. */
export const isLockedMip = (request: SurfaceRequest) => request.localPage === LOCKED_MIP

/** A request whose numbers are written again each time its imprint is asked (`MeshImprintsInstance.lawRequests`). */
export type HeldRequest = { -readonly [K in keyof SurfaceRequest]: SurfaceRequest[K] }

/** A placement of a mesh that has imprints: what the scene knows of it. */
export interface Placement {
  readonly id: number
  /** Its place in the order the cache's placements were made in (`SurfaceAtlas.placements`): the cull's order. */
  readonly order: number
  /** Its matrix, metres, by column. */
  readonly world: Float64Array
  readonly mesh: MeshImprints
  /** The same for placements whose imprints may copy one another, -1 for none. */
  readonly shareId: number
  readonly emissive: boolean
  /** Whether its material is opaque or masked: a translucent one has no imprints unless the scene asks
   *  for them. */
  readonly opaqueOrMasked: boolean
  /** The mask of the light groups of its object (`../../contracts/lightGroupsAbi.ts`). */
  lightGroups: number
  /** Its box in the world, centimetres: `minX, minY, minZ, maxX, maxY, maxZ`, and its greater half
   *  side. */
  readonly bounds: Float64Array
  extentMax: number
  /** Whether its mesh imprints are in the scene. */
  visible: boolean
  /** Whether it can have mesh imprints: false once its mesh imprints were refused. */
  validMeshImprints: boolean
  /** The index of its mesh imprints, -1 while it has none. */
  meshImprints: number
}

/** What the passes of an image counted. */
interface SurfaceAtlasStats {
  /** The placements that wanted mesh imprints, the imprints that wanted a level, the finer pages
   *  requested that an update serves (`servesFinePage`). */
  meshImprintsToAdd: number
  lockedImprintsToUpdate: number
  hiResPagesToAdd: number
  /** The placements the image judged against the eyes (`cullPlacements`), and the imprints it asked the law about
   *  (`planRequests`): those whose answers the eyes' travel or a change may have moved; the answers its watches read
   *  to find them, one by one (`createWatch`), none on an image that walks them all. */
  placementsCulled: number
  imprintsAsked: number
  answersRead: number
  /** The texels the imprints the law keeps would take in the atlas at the levels it asks. */
  desiredTexels: number
  /** The scene operations of the last image, for the debug table: the count of the placements that wanted mesh imprints (`addOps`) or lost them (`removeOps`), then the ids of the first few. */
  addOps: Uint32Array
  removeOps: Uint32Array
}

/** The words a scene operation list holds: the count, then the ids of the first operations. */
const SCENE_OPS_WORDS = 8

/** Indices each listed once, in the order they came. */
export type IndexList = ReturnType<typeof createMarkedList>

/** The indices the GPU's tables have not heard of since the last upload, each once. */
interface SurfaceAtlasChanges {
  readonly imprints: IndexList
  readonly meshImprints: IndexList
  readonly pages: IndexList
  /** The placements whose mesh imprints came or went: the table that takes a placement to its mesh
   *  imprints (a placement is named by a small whole number, the rank that indexes that table). */
  readonly placements: IndexList
  /** The placements whose record in the GPU-driven update's table (`gpuDriven.ts`) is out of date: made, moved, removed, or whose mesh imprints came or went. */
  readonly groups: IndexList
}

/** The surface atlas of a scene. */
export interface SurfaceAtlas {
  /** The settings of the last image. */
  settings: SurfaceAtlasSettings
  /** The pages along a side of the atlas, 0 before the first image. */
  atlasPages: number
  /** Whether the atlas keeps its albedo, normal and emission in blocks (`surfaceAtlasCompress`): the
   *  atlas is made again, and emptied, when that changes. */
  compressed: boolean
  /** The pre-exposure the imprints' light was captured under (`UpdateView.preExposure`): the atlas is made again, and emptied, when it changes. */
  preExposure: number
  /** The format the atlas stores its light in (`UpdateView.light`): the atlas is made again, and emptied, when it changes. */
  light: string
  /** Who holds the pool pages. */
  allocator: PageAllocator
  readonly imprints: SpanArray<Imprint>
  readonly meshImprints: SpanArray<MeshImprintsInstance>
  readonly pages: SpanArray<Page>
  readonly placements: Map<number, Placement>
  /** The mapped pages that are not locked, by the image they were last read at: the pages that
   *  leave the atlas when it needs room. */
  readonly unlocked: KeyedHeap
  /** The mapped pages by the update frame they were last captured at: the oldest are captured
   *  again. */
  readonly captured: KeyedHeap
  /** The pages asked to be captured again, by the frame of the request. */
  readonly recapture: KeyedHeap
  /** The update frame the surfaces last changed at beyond what `recapture` hears (`UpdateView.surfacesChanged`): a page captured since holds what they show,
   *  and captured again it would give the same texels. */
  surfacesChangedAt: number
  readonly sharing: ImprintSharing
  /** Whether imprints copy one another, and whether an imprint that lowers its level takes it from its own
   *  finer one, as of the last image. */
  allowImprintSharing: boolean
  allowDownsampleFromSelf: boolean
  /** The update frame (the clock of captures and of the light's updates) and the feedback frame
   *  (the clock of the pages' last reads). */
  frame: number
  feedbackFrame: number
  /** The number the next placement made takes (`Placement.order`). */
  placementsMade: number
  /** The eyes' odometer (`eyeTravel.ts`), and what the cull and the law keep of their answers under it. */
  readonly travel: EyeTravel
  readonly culling: PlacementCulling
  readonly law: MeshImprintsLaw
  readonly changes: SurfaceAtlasChanges
  readonly stats: SurfaceAtlasStats
}

/** A surface atlas with nothing in it: its atlas is made at the first image. */
export function createSurfaceAtlas(settings: SurfaceAtlasSettings): SurfaceAtlas {
  return {
    settings,
    atlasPages: 0,
    compressed: false,
    preExposure: 0,
    light: '',
    allocator: createPageAllocator(0, 0),
    imprints: createSpanArray<Imprint>(),
    meshImprints: createSpanArray<MeshImprintsInstance>(),
    pages: createSpanArray<Page>(),
    placements: new Map(),
    unlocked: createKeyedHeap(),
    captured: createKeyedHeap(),
    recapture: createKeyedHeap(),
    surfacesChangedAt: 0,
    sharing: createImprintSharing(),
    allowImprintSharing: false,
    allowDownsampleFromSelf: false,
    frame: 1,
    feedbackFrame: 0,
    placementsMade: 0,
    travel: createEyeTravel(),
    culling: createCulling(),
    law: createLaw(),
    changes: {
      imprints: createMarkedList(),
      meshImprints: createMarkedList(),
      pages: createMarkedList(),
      placements: createMarkedList(),
      groups: createMarkedList(),
    },
    stats: {
      meshImprintsToAdd: 0,
      lockedImprintsToUpdate: 0,
      hiResPagesToAdd: 0,
      placementsCulled: 0,
      imprintsAsked: 0,
      answersRead: 0,
      desiredTexels: 0,
      addOps: new Uint32Array(SCENE_OPS_WORDS),
      removeOps: new Uint32Array(SCENE_OPS_WORDS),
    },
  }
}
