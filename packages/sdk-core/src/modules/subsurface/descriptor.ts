import { defineModule } from '../descriptor.ts'

/**
 * The subsurface module: the screen-space scattering of the light under a surface of the subsurface-profile model — skin and the like
 * —, the passes that spread its diffuse light over its neighbours, drawn by code fetched the first time an image of a surface that may
 * carry the model wants it. On unless a source switches it off, so a page that says nothing draws its skin as it always did. Off, it
 * holds nothing: no pass, no target, no program, no code fetched; the materials and their profiles stay declared, a surface of the
 * model lit as a plain one — the image the settings' `subsurfaceScattering` off draws —, and scattered again when it is switched back
 * on. A switch over the setting `subsurfaceScattering`, never in its place; the family's other settings say how the passes draw, and
 * the lighting reads two of them whatever it says. It has no parts.
 */
export const SUBSURFACE_MODULE = defineModule({
  name: 'subsurface',
  summary:
    'The screen-space scattering of the light under skin and the other subsurface-profile surfaces, its passes fetched with the first image that wants them.',
  enabledByDefault: true,
  requires: [],
  parts: [],
  switches: { subsurfaceScattering: false },
})
