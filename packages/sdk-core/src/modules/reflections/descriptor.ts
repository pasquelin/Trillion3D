import { defineModule } from '../descriptor.ts'

/**
 * The traced reflections module: the trace of what each surface reflects — the rays a pixel casts
 * through the screen, the scene's field or its triangles, reused, accumulated and filtered into the
 * reflection the lighting resolves, and the see-through surfaces drawn by rays —, made by code
 * fetched the first time an image of a session wants it. On unless a source switches it off, so a
 * page that says nothing draws as it always did. A switch over `reflectionQuality`, never in its
 * place: while it runs, the settings as every layer resolves them (a saved scene, the page, the
 * editor) decide, as before the module. Off, the image is the one `reflectionQuality: 'off'` draws —
 * no ray traced through the scene, the screen-space reflections in its place where their method
 * (`reflectionTraceKind`) is not `'off'`, else the surfaces reading the probes' field, the reflection
 * view still staged for the view probes and the translucency's light — and the see-through surfaces are drawn by the raster:
 * nothing of its code is fetched and the trace holds nothing on the GPU. The settings stay as written
 * and trace again when it is switched back on. It has no parts.
 */
export const REFLECTIONS_MODULE = defineModule({
  name: 'reflections',
  summary:
    'The traced reflections of every surface and the see-through surfaces drawn by rays, their trace fetched with the first image that traces.',
  enabledByDefault: true,
  requires: [],
  parts: [],
  switches: { reflectionQuality: 'off' },
})
