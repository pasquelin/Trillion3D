import { defineModule } from '../descriptor.ts'

/**
 * The bounce module: the light that bounces — the world's probes and their pool, the radiance cache,
 * the screen probes, the irradiance field, the reservoir gather and the translucency volume's
 * making —, made by code fetched as a session's preparation starts where an image would run it. On
 * unless a source switches it off, so a page that says nothing draws as it always did. A switch over
 * the `bounce` switch and the screen probes' settings, never in their place: while it runs, they
 * decide, as before the module. Off, the image is the one `bounce: false` draws — no probe rigged,
 * the pixels reading the sky light's irradiance —: nothing of its code is fetched and the bounce
 * holds nothing on the GPU, the probes, their caches, the screen probes and the translucency volume
 * given back. The settings stay as written and bounce again when it is switched back on, the probes
 * rigged and converging again. It has no parts.
 */
export const BOUNCE_MODULE = defineModule({
  name: 'bounce',
  summary:
    'The light that bounces: the probes, the radiance cache, the screen probes and the irradiance field, fetched as a session that bounces is prepared.',
  enabledByDefault: true,
  requires: [],
  parts: [],
  switches: { bounce: false },
})
