import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import {
  BOUNCE_LIGHT_VIEW,
  INDIRECT_DIFFUSE_LIGHT_VIEW,
  lightViewCode,
} from '../../visibility/shader/shadeMode.ts'

/** The diffuse colour the lighting view shows every surface with, as WGSL text: the reference's default brightness of a lighting-only view, 0.3. */
export const LIGHTING_ONLY_BRIGHTNESS = '0.3'

/** The codes of the views of the lit image a lighting program tests (`LIT_VIEWS`, `lightViewCode`; zero the lit image itself): the reflection
 *  alone, the share of the light the shadows let through, the lighting on a grey surface, the irradiance the screen probes hold, the indirect
 *  diffuse light alone on a grey. */
export const LIT_VIEW = {
  reflections: lightViewCode('reflections'),
  shadows: lightViewCode('shadows'),
  lighting: lightViewCode('lighting'),
  bounce: BOUNCE_LIGHT_VIEW,
  indirectDiffuse: INDIRECT_DIFFUSE_LIGHT_VIEW,
} as const

/**
 * THE RULES OF THE VIEWS OF THE LIT IMAGE ON A SURFACE, written once for every program that lights one: the deferred passes over the opaque
 * surfaces (`../deferred/litSurfaceWgsl.ts`, `../deferred/lightPassWgsl.ts`, the sampled lighting's closures) and the forward programs of the
 * translucent layers (`../../blend/litViewWgsl.ts`), so that a pane shows a view's term by the very rule an opaque surface does. `code` is the
 * view's (`LIT_VIEW`), one word of a uniform a program reads once: a branch on it takes the same way for every pixel.
 * - `litViewSurface`: the colour and metalness a surface is lit with, `.w` the metalness: under the lighting view the diffuse grey of
 *   `LIGHTING_ONLY_BRIGHTNESS` with no metal, which would spend it; else the surface's own;
 * - `litViewSpecular`: the specular it is lit with (`surfaceSpecular`): none under the lighting view — with no metal, neither a dielectric's
 *   nor a metal's reflectance (`surfaceF0` zero): no light's lobe, no reflection, nothing taken by a Fresnel —; else its own;
 * - `litViewVisibility`: what the shadows' view shows of a walk of lights summed as a shadow catcher sums it (`CATCHER_SHADOWED`: the light its
 *   shadows let through in `x`, all of it in `y`): their ratio, white where no shadowed light reaches.
 * Where no view is on, each gives its input back bit for bit.
 */
export const LIT_VIEW_WGSL = wgslBlock(
  'LIT_VIEW_WGSL',
  [],
  `fn litViewSurface(code:u32,rgb:vec3f,metal:f32)->vec4f{return select(vec4f(rgb,metal),vec4f(vec3f(${LIGHTING_ONLY_BRIGHTNESS}),0.0),code==${LIT_VIEW.lighting}u);}
fn litViewSpecular(code:u32,specular:f32)->f32{return select(specular,0.0,code==${LIT_VIEW.lighting}u);}
fn litViewVisibility(seen:vec3f)->vec3f{return vec3f(select(1.0,seen.x/seen.y,seen.y>0.0));}`,
)
