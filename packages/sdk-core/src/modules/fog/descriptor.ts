import { defineModule } from '../descriptor.ts'

/**
 * The fog module: the volumetric fog — the volume of the scene's height fog, lit by the lights, the
 * sky light, the baked light and the sun's light function, with the objects of the volume material
 * domain voxelised into it — and the local fog volumes, drawn by code fetched the first time an image
 * of a session whose fog builds a volume or that holds a local fog volume wants it. On unless a
 * source switches it off, so a page that says nothing draws its fog as it always did. A switch over
 * the fog's settings and the scene's fog, never in their place: while it runs, the settings as every
 * layer resolves them (`volumetricFogQuality`, `localFogVolumes`, `fogEnabled`… — a saved scene, a
 * quality level, the page, the editor) and the scene's height fog decide, as before the module. Off,
 * no volume is built and no local fog volume is drawn whatever they say — the image is the one a
 * `volumetricFogQuality` of `off` with `localFogVolumes` off draws —: nothing of its code is
 * fetched, its passes hold nothing on the GPU, and the light buffer holds no local volume. The height
 * fog itself is no part of it: its analytic law, its cubemap and the fog drawn into textures of its
 * own are the scene's fog (the sky's `heightFog` part, a scene's environment), drawn whatever the
 * module says. The scene's fog and its local fog volumes stay declared and are drawn again when it
 * is switched back on. It has no parts.
 */
export const FOG_MODULE = defineModule({
  name: 'fog',
  summary:
    "The volumetric fog and the local fog volumes: the height fog's volume, lit and shadowed, and the fog volumes placed in the scene, their passes fetched with the first image that draws one.",
  enabledByDefault: true,
  requires: [],
  parts: [],
  switches: { volumetricFogQuality: 'off', localFogVolumes: false },
})
