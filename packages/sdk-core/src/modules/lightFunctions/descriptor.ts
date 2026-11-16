import { defineModule } from '../descriptor.ts'

/**
 * The light functions module: the materials of the light-function domain a lamp wears
 * (`light.lightFunction`), which shape and colour its light — drawn into one atlas the lit passes,
 * the fog, the bounce and the translucent layers read, evaluated apart from it by the surface
 * cache for the lamps it holds no slot of, and drawn for the fog's sun by the fog module. On unless
 * a source switches it off, so a page that says nothing draws its lamps' functions as it always
 * did. A switch over the settings (`lightFunction…`), never in their place: while it runs they
 * decide as before. Off, every lamp shines as one that wears none — the image a view that draws no
 * light function shows —: no atlas drawn, no material program asked, no function evaluated for the
 * surface cache nor for the fog's sun. Nothing is refused: a lamp's light function is a field of its
 * node, held as written, worn again when it is switched back on, and the settings stay as written.
 * It has no parts.
 */
export const LIGHT_FUNCTIONS_MODULE = defineModule({
  name: 'lightFunctions',
  summary:
    'The light functions: the materials a lamp wears to shape and colour its light, drawn into one atlas the lit passes read.',
  enabledByDefault: true,
  requires: [],
  parts: [],
})
