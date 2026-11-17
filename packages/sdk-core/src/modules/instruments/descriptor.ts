import { defineModule } from '../descriptor.ts'

/**
 * The instruments module: the debug views drawn over a world's composed image — the shadow maps'
 * casters, clipmap and statistics, the sorted translucency's figures, the clouds' maps, the light
 * grid, the translucent light volume's table, the world field's page statistics, the rect
 * lights' and the light profiles' atlases, the surface atlas's tables and boxes and the probes'
 * views —, which `world.diagnostic` and the debug settings ask. On unless a source switches it off,
 * so a page that says nothing draws them as it always did. Off, none is drawn whatever the mode
 * and the settings say, their code is never fetched, and nothing is copied, kept nor marked for
 * them. Nothing is refused: the mode and the settings stay as written, and the views are drawn again
 * where it is switched back on. The diagnostic modes the lit programs draw in place of the image
 * (a raw view of the base colour, the lighting…) are no part of it: they are the page's word on
 * what the image shows. Its views are the modes `world.diagnostic` asks one of them by, those its
 * row wants alone (`debugViewsWanted`), in the order the diagnostic modes are declared
 * (`DIAGNOSTICS`). It has no parts.
 */
export const INSTRUMENTS_MODULE = defineModule({
  name: 'instruments',
  summary:
    'The instruments: the debug views drawn over the image that the diagnostic mode and the debug settings ask; off, none is drawn nor its code fetched.',
  enabledByDefault: true,
  requires: [],
  parts: [],
  views: [
    'paged-shadow-map-shadow-casters',
    'paged-shadow-map-clipmap-virtual-space',
    'rect-light-atlas',
    'light-profile-atlas',
    'surface-atlas-direct-stats',
    'surface-atlas-indirect-stats',
    'surface-atlas-direct-lighting-stats',
    'surface-atlas-scene-stats',
    'surface-atlas-primitive-groups',
    'probe-cache-stats',
    'view-probe-gather-debug',
    'view-probe-placement',
    'view-probe-traces',
    'reflection-traces',
    'reflection-stages',
    'reflection-history',
    'probe-cache-probes',
    'scene-visualization',
    'material-properties',
    'view-probe-tile-stats',
  ],
})
