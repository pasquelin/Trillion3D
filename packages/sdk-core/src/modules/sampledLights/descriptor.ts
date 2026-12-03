import { defineModule } from '../descriptor.ts'

/**
 * The sampled lights module: the lighting that draws, for every pixel, a few lights among the many
 * that reach it, traces one shadow ray a draw and denoises the result over time and space, so the
 * cost of many shadow casting lights stays fixed — over the surfaces, the nearest translucent layer,
 * the fog's and the translucent light volume's cells and the hair strands —, drawn by code fetched the
 * first time an image wants it. Off unless a source switches it on: the setting `sampledLights`
 * (`world.sampledLights`, `createWorld`'s options) is the page's word on it. Off, it holds nothing:
 * no pass, no target, no history, no program, no code fetched; the lights are walked by the lit
 * passes, and its settings stay as written, read again when it is switched back on. It has no parts.
 */
export const SAMPLED_LIGHTS_MODULE = defineModule({
  name: 'sampledLights',
  summary:
    'The lighting that samples a few of the many lights reaching each pixel, traces one shadow ray a sample and denoises the result, at a fixed cost.',
  enabledByDefault: false,
  requires: [],
  parts: [],
  switches: { sampledLights: false },
})
