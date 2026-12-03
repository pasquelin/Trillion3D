import { defineModule } from '../descriptor.ts'

/**
 * The path tracing module: the render mode that draws a world's views by tracing the scene's
 * triangles bounce after bounce, the samples of each image added to those of the one before while
 * the view stands still, and the denoiser of the last sample — its code fetched by the first image
 * that wants it, behind the renderer's pass slots. Off unless a source switches it on: the
 * `pathTracing` setting a page writes (`createWorld`'s `pathTracing`, `world.pathTracing`) is the
 * page's word on it, as `world.modules.set('pathTracing', on)` is, so a page that says nothing draws
 * as it always did, without it. Off, it holds nothing: no accumulation, no target, no table, no
 * pipeline, no code fetched; the other `pathTracing…` settings stay as written and are read again
 * when it is switched back on, its accumulation starting over.
 */
export const PATH_TRACING_MODULE = defineModule({
  name: 'pathTracing',
  summary:
    "The path tracer: a world's views drawn by tracing the scene's triangles bounce after bounce, the samples added while the view stands still, and its denoiser.",
  enabledByDefault: false,
  requires: [],
  parts: [],
  switches: { pathTracing: false },
})
