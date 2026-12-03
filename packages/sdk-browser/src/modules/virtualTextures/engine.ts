/**
 * The virtual textures' door to the renderer: what a session's seat on the texture pages streams
 * with — the feedback's reduction and the readback an image leaves with (`createTilePublish`), the
 * requests read from it (`createTileRequests`) and the pump that serves them (`createTilePump`).
 * Their code rides with the renderer: every textured scene's first image streams through it. The
 * barrier's settle and the image's hearing are parts with doors of their own (`barrier/engine.ts`,
 * `hearing/engine.ts`). The read side every textured program binds or reads whatever they do — the
 * atlases, page tables, pools and tails, the sampling, the feedback's request text and constants,
 * the seat and its residency — stays in `materials/virtual/`.
 */
export { createTilePublish } from './publish.ts'
export { createTileRequests } from './requests.ts'
export { createTilePump } from './pump.ts'
