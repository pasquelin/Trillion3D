import { defineModule } from '../descriptor.ts'

/**
 * The cube captures module: the scene's cube captures (`object.cubeCapture`,
 * `addCubeCapture`) — each drawn aside from its place through the six faces of a cube between
 * two images, the cube filtered by roughness, and read by the surfaces' rough reflections that
 * neither the screen nor the scene answer, under the sky light —, made by code fetched the first
 * time an image of a session whose scene holds a capture wants it. On unless a source switches it
 * off, so a page that says nothing has its captures lit as it always did. A switch over the
 * captures' setting `cubeCaptures`, never in its place: while it runs, the settings as every
 * layer resolves them (a saved scene, the page, the editor) decide, as before the module. Off, no
 * capture is made whatever they say — the image is the one `cubeCaptures: false` draws, the
 * lighting reading none —: nothing of its code is fetched and it holds nothing on the GPU. The
 * scene's captures stay declared, added, changed and removed as before, and are captured again
 * when it is switched back on. It has no parts.
 */
export const CUBE_CAPTURES_MODULE = defineModule({
  name: 'cubeCaptures',
  summary:
    "The cube captures: cubes of the scene drawn from the captures' places that the rough reflections read, fetched with the first image that makes one.",
  enabledByDefault: true,
  requires: [],
  parts: [],
  switches: { cubeCaptures: false },
})
