import { defineModule } from '../descriptor.ts'

/**
 * The displacement module: the displaced relief — a material's displacement map cutting its
 * triangles into micro-triangles a few pixels across and pushing each corner along the surface's
 * normal, in the image and in the shadow maps, each frame, the detail following the pixels —, drawn
 * by code fetched the first time an image of a session whose scene holds a displaced surface wants
 * it. On unless a source switches it off, so a page that says nothing draws its displaced surfaces
 * as it always did. A switch over the `tessellation` setting and the scene's displaced materials,
 * never in their place: while it runs they decide as before the module, and the tessellation's
 * settings (`tessellation…` — a saved scene, a quality level, the page, the editor) are read as
 * every layer resolves them. Off, nothing is tessellated whatever they say: the displaced surfaces
 * are drawn flat, the triangles they are made of, and cast flat into the shadow maps — the image a
 * `tessellation` of `false` draws —; nothing of its code is fetched and no raster holds anything of
 * it. The materials stay as written and are drawn displaced again when it is switched back on. It
 * has no parts.
 */
export const DISPLACEMENT_MODULE = defineModule({
  name: 'displacement',
  summary:
    "The displaced relief: a material's displacement map tessellated into micro-triangles each frame, in the image and the shadow maps; off, the displaced surfaces are drawn flat.",
  enabledByDefault: true,
  requires: [],
  parts: [],
  switches: { tessellation: false },
})
