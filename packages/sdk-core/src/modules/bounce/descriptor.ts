import { defineModule } from '../descriptor.ts'

/**
 * The bounce module: the light that bounces — the world's probes and their pool, the probe cache,
 * the view probes, the diffuse grid, the resampled gather and the translucent light volume's
 * making —, made by code fetched as a session's preparation starts where an image would run it. On
 * unless a source switches it off, so a page that says nothing draws as it always did. A switch over
 * the `bounce` switch and the view probes' settings, never in their place: while it runs, they
 * decide, as before the module. Off, the image is the one `bounce: false` draws — no probe rigged,
 * the pixels reading the sky light's irradiance —: nothing of its code is fetched and the bounce
 * holds nothing on the GPU, the probes, their caches, the view probes and the translucent light volume
 * given back. The settings stay as written and bounce again when it is switched back on, the probes
 * rigged and converging again. It has no parts.
 */
export const BOUNCE_MODULE = defineModule({
  name: 'bounce',
  summary:
    'The light that bounces: the probes, the probe cache, the view probes and the diffuse grid, fetched as a session that bounces is prepared.',
  enabledByDefault: true,
  requires: [],
  parts: [],
  switches: { bounce: false },
})
