import { defineModule } from '../descriptor.ts'

/**
 * The planar reflections module: the scene's planar reflections (`object.planarReflection`,
 * `addPlanarReflection`) — each a mirror the scene is drawn in again before the main view, from the
 * camera reflected across its plane, and laid over the reflection the surfaces near the plane read
 * —, drawn by code fetched the first time an image of a session whose scene holds one wants it. On
 * unless a source switches it off, so a page that says nothing has its mirrors drawn as it always
 * did. Off, no mirrored view is drawn nor laid — the image is the one a scene holding no planar
 * reflection draws, the surfaces reading the screen's and the environment's reflection —: nothing
 * of its code is fetched and it holds nothing on the GPU. The scene's planar reflections stay
 * declared, added, changed and removed as before, and are drawn again when it is switched back on.
 * It has no parts.
 */
export const PLANAR_REFLECTIONS_MODULE = defineModule({
  name: 'planarReflections',
  summary:
    'The planar reflections: mirrors the scene is drawn in again from the camera reflected across their plane, fetched with the first image of a scene that holds one.',
  enabledByDefault: true,
  requires: [],
  parts: [],
})
