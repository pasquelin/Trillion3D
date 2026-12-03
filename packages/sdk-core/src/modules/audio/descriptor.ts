import { defineModule } from '../descriptor.ts'

/**
 * The audio module: a world's sounds (`object.sound`), its audio volumes, its listener
 * (`world.listener`) and their mix on the page's one audio context, whose code is fetched by the
 * first sound a world plays. On unless a source switches it off, so a page that says nothing hears
 * its sounds as it always did. Off, the world plays nothing, as a headless world plays nothing: no
 * voice, no audio context of its own held, no frame hook, no code fetched; its sounds, volumes and
 * listener's fields stay declared — a sound playing at the stop kept as a start where it stood, a
 * start asked meanwhile held —, and its scene's sounds start again as if each entered it then
 * when it is switched back on, what played going on from where it stood. It has no parts: its
 * occlusion, its rooms and its mix are one pass over the world's voices.
 */
export const AUDIO_MODULE = defineModule({
  name: 'audio',
  summary:
    "The sounds of a world, its audio volumes and its listener, mixed on the page's one audio context, their code fetched by the first sound played.",
  enabledByDefault: true,
  requires: [],
  parts: [],
})
