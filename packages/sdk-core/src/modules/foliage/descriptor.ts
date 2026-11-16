import { defineModule } from '../descriptor.ts'

/**
 * On unless a
 * source switches it off, so a page that says nothing places and draws as it always did. Off,
 * nothing of it is fetched: a surface read and a query at once are refused (`MODULE_OFF`), the
 * surfaces the world's models held are let go, and the copies that scale with the density are drawn
 * none — as at a density of 0, the value it is a switch over (`switches`) —, every copy kept as
 * declared and drawn again at its start. The terrain's grass is no part of it: it is the terrain
 * module's part `grass`. It has no parts.
 */
export const FOLIAGE_MODULE = defineModule({
  name: 'foliage',
  summary:
    "The foliage: the copies of models that scale with the world's foliage density, and the surfaces and queries at once a brush places them by.",
  enabledByDefault: true,
  requires: [],
  parts: [],
  switches: { foliageDensityScale: 0 },
})
