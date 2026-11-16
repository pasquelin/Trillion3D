import type { PathTracingOptions } from '../../../../sdk-core/src/contracts/pathTracingOptions.ts'
import type { FamilyValues } from '../../../../sdk-core/src/runtime/settingFamilies.ts'

/** The world's render mode by rule (`SETTING_FAMILIES`): the path tracer, read and written as the other image settings are
 *  (`WorldImageSettings`). */
export interface WorldPathTracingSettings {
  /** The path tracer's settings, each by its field (`WorldOptions`), resolved over the page: `pathTracing` (false) draws the view by
   *  tracing the scene's triangles bounce after bounce, the samples of each image added to those of the one before while the view
   *  stands still — a render mode of the view in place of the frame's lighting —, and the other settings (`pathTracing…`) its
   *  samples, bounces, denoiser, lights and air. `pathTracing` is the page's word on the path tracing module, as
   *  `world.modules.set('pathTracing', on)` is: a stronger word (the editor's) holds over it, and it reads as written —
   *  `world.modules.state('pathTracing').enabled` says whether the views are traced. Written, the settings named apply from the next frame, the session kept — one `null` gives it back its default, one
   *  left out stays —; one a setting does not take is refused. */
  get pathTracing(): FamilyValues<'pathTracing'>
  set pathTracing(options: PathTracingOptions)
}
