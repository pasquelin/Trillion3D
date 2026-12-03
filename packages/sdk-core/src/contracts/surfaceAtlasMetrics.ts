/**
 * What the surface atlas did in the last image (`ShadowFrameMetrics.surfaceAtlas`): the imprints its
 * atlas holds, how full the atlas is, what the image captured, and why the cache is off where it is.
 * `null` while the cache is not made: nothing asked it (a view that shows it, a ray that reads it),
 * or the scene's meshes keep no imprint.
 */
export interface SurfaceAtlasFrameMetrics {
  /** The side, in texels, of the atlas and of the capture atlas where the image's pages are drawn. */
  atlasSide: number
  /** The side, in texels, of the capture atlas. */
  captureSide: number
  /** The GPU bytes the atlases, the tables and the capture's surfaces hold. */
  bytes: number
  /** The placements followed, and, of them, the mesh imprints and the imprints in the scene. */
  placements: number
  /** The mesh imprints among the placements followed. */
  meshImprints: number
  /** The imprints in the scene the image followed. */
  imprints: number
  /** The pool pages of the atlas taken — whole or cut into parts — and all of them: the share is
   *  how full the atlas is. */
  pagesUsed: number
  /** All the pool pages of the atlas, taken or not. */
  pagesTotal: number
  /** The pages the image gave new texels because something asked for them — new to the atlas, or
   *  captured again after a change —, the pages it copied from another imprint's texels, the pages it
   *  captured again only to follow the materials (the periodic refresh, which keeps the light of the
   *  page), and those it asked for that no raster drew (they are asked again). */
  captured: number
  /** The pages the image copied from another imprint's texels. */
  copied: number
  /** The pages captured again only to follow the materials (the periodic refresh). */
  refreshed: number
  /** The pages the image asked for that no raster drew; they are asked again. */
  waiting: number
  /** The placements that wanted mesh imprints and had none. */
  meshImprintsToAdd: number
  /** The imprints that wanted a level, among those the cache's law keeps locked. */
  lockedImprintsToUpdate: number
  /** The finer pages the feedback asked for that an update serves (`servesFinePage`). */
  hiResPagesToAdd: number
  /** The texels the imprints the cache's law keeps would take in the atlas. */
  desiredTexels: number
  /** What the image walked: the placements it polled against their roots, those it judged against the eyes, and
   *  the imprints it asked the law about — those a write, a change or the eyes' travel may have moved, none on a still
   *  view of a still world —; the answers held under the eyes' travel it read one by one to find them, those the
   *  eyes passed and those beside them, none where it walked them all. */
  placementsPolled: number
  /** The placements it judged against the eyes (see `placementsPolled`). */
  placementsCulled: number
  /** The imprints it asked the law about (see `placementsPolled`). */
  imprintsAsked: number
  /** The held answers it read one by one under the eyes' travel (see `placementsPolled`). */
  answersRead: number
  /** Whether a raster of the imprints' views is plugged in: without one no page is captured. */
  raster: boolean
  /** Why the cache is off, none while it runs: the memory budget left no room for its atlases, a
   *  piece of the capture could not be made. */
  why: string | null
  /** Whether the atlas keeps its albedo, normal and emission in blocks (BC7, BC5, BC6H: a quarter of
   *  the bytes of the plain layers, `surfaceAtlasCompress`), and, where it does not, why: the setting is
   *  0, or the device lacks the block formats. */
  compressed: boolean
  /** Why the atlas is not compressed; `null` while it is. The setting is 0, or the device lacks the
   *  block formats. */
  compressionWhy: string | null
}
