import { defineModule } from '../descriptor.ts'

/**
 * The water module: the single-layer water — a surface whose material wires a water output, seen
 * through one layer —, its passes (the scene's copies, the tiles that hold water, the shading of
 * its volume and lights, its sun's shadow and its reflection's composite) drawn by code fetched the
 * first time an image of a scene that holds water wants it. On unless a source switches it off, so
 * a page that says nothing draws its water as it always did. A switch over the setting
 * `singleLayerWater`, not the setting itself: while it runs, the setting as every layer resolves it
 * (a saved scene, the page, the explorer, the editor) decides, as before the module. Off, a water
 * surface is drawn by no pass of its own whatever the setting says — the scene is seen where it
 * lies, as with that setting off —, nothing of its code is fetched and its passes hold no target
 * nor mask (their programs, once made, are kept for a start); the blend program still holds the
 * water's stage, compiled on the scene's materials whatever the module says, and the front layer
 * and the translucent shadows read the surface as they do then. Its settings stay as written, read
 * again when it is switched back on. It has no parts.
 */
export const WATER_MODULE = defineModule({
  name: 'water',
  summary:
    'The single-layer water: the surfaces whose material is water, shaded over the scene seen through them, their passes fetched with the first image that holds one.',
  enabledByDefault: true,
  requires: [],
  parts: [],
  switches: { singleLayerWater: false },
})
