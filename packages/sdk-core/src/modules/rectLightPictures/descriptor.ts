import { defineModule } from '../descriptor.ts'

/**
 * The rect light pictures module: the pictures a rectangle light maps on its face
 * (`light.sourceTexture`, the images the page registers with `world.setRectLightTexture`), kept in
 * one atlas the lit programs, the surface atlas, the sampled lighting and the fog read. On unless a
 * source switches it off, so a page that says nothing draws its pictured rectangles as it always
 * did. Off, every rectangle shines as one that names no picture — the image a scene whose
 * rectangles name none draws —: no atlas made nor drawn, none of its programs asked, the lit
 * programs asked and bound as for such a scene. Nothing is refused: a rectangle's `sourceTexture`
 * is a field of its node, held as written, and a picture registered while it is off is held as
 * registered; they are worn again when it is switched back on, and the `rectLightAtlas…` settings
 * stay as written. It has no parts.
 */
export const RECT_LIGHT_PICTURES_MODULE = defineModule({
  name: 'rectLightPictures',
  summary:
    'The rect light pictures: the images the rectangle lights map on their faces, kept in one atlas the lit programs read.',
  enabledByDefault: true,
  requires: [],
  parts: [],
})
