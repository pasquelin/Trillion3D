import { defineModule } from '../descriptor.ts'

/**
 * The light patterns module: the materials of the light-pattern domain a lamp wears
 * (`light.lightPattern`), which shape and colour its light — drawn into one atlas the lit passes,
 * the fog, the bounce and the translucent layers read, evaluated apart from it by the surface
 * atlas for the lamps it holds no slot of, and drawn for the fog's sun by the fog module. On unless
 * a source switches it off, so a page that says nothing draws its lamps' functions as it always
 * did. A switch over the settings (`lightPattern…`), never in their place: while it runs they
 * decide as before. Off, every lamp shines as one that wears none — the image a view that draws no
 * light pattern shows —: no atlas drawn, no material program asked, no function evaluated for the
 * surface atlas nor for the fog's sun. Nothing is refused: a lamp's light pattern is a field of its
 * node, held as written, worn again when it is switched back on, and the settings stay as written.
 * It has no parts.
 */
export const LIGHT_PATTERNS_MODULE = defineModule({
  name: 'lightPatterns',
  summary:
    'The light patterns: the materials a lamp wears to shape and colour its light, drawn into one atlas the lit passes read.',
  enabledByDefault: true,
  requires: [],
  parts: [],
})
