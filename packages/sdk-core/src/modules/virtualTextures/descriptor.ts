import { defineModule } from '../descriptor.ts'

/**
 * The virtual textures module: the streaming of the textures the materials wear — each image's
 * feedback of the tiles its pixels read, reduced and read back, the tiles it names read from their
 * cooked levels and copied into the pools, the warm-up asks of what an image is about to draw, the
 * pools grown where they run out of places and a flush's convergence. On unless a source switches
 * it off, so a page that says nothing streams its textures as it always did. Off, a session streams
 * nothing: no feedback written, read back nor heard, no tile read nor copied, no warm-up asked, no
 * pool grown; every texture is drawn from what its pages hold — its tail, pinned from the
 * preparation, which is the whole texture where it is no larger, and the tiles already resident —,
 * so a session opened while it is off draws each texture at its tail. A scene that wears no texture
 * draws the same image either way. Nothing is refused: the textures stay worn, the memory budgets
 * and the filtering settings stay as written, and the streaming takes up again where it is switched
 * back on. It has no parts.
 */
export const VIRTUAL_TEXTURES_MODULE = defineModule({
  name: 'virtualTextures',
  summary:
    "The virtual textures' streaming: the tiles each image's feedback names read and copied into the texture pools; off, every texture is drawn from what its pages hold, its tail at the least.",
  enabledByDefault: true,
  requires: [],
  parts: [],
})
