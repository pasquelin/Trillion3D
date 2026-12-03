import { defineModule } from '../descriptor.ts'

/**
 * The hair module: the hair strands — the grooms of a compiled scene, drawn strand by strand —,
 * their visibility, light, shadows, composition and debug views drawn by code fetched the first
 * time an image of a session whose cache carries strands wants it. On unless a source switches it
 * off, so a page that says nothing draws its strands as it always did. A switch over the setting
 * `hairStrands`, never in its place: while it runs, the setting as every layer resolves it (a saved
 * scene, the page, the editor; no quality level writes it) decides, as before the module. Off, no
 * strand is drawn, shadowed nor laid whatever the setting says, and nothing stands in their place
 * — the strands are no fallback mesh —: nothing of its code is fetched, the strands' file is not read
 * and its passes hold nothing on the GPU. The grooms are the compiled scene's, read from its cache
 * again when it is switched back on, and the `hairStrands…` settings stay as written. It has no
 * parts.
 */
export const HAIR_MODULE = defineModule({
  name: 'hair',
  summary:
    "The hair strands: the grooms of a compiled scene drawn strand by strand, lit and shadowed, their passes fetched with the first image of a scene that carries some while the strands' setting is on.",
  enabledByDefault: true,
  requires: [],
  parts: [],
  switches: { hairStrands: false },
})
