/**
 * The schema of the bloom pass's two parts a page writes as objects (`effect.bloom({ convolution,
 * dirtMask })`, `Bloom.convolution`, `Bloom.dirtMask`), each field by its name with its kind,
 * default, bounds and meaning, by rule (`ruleProperties`), as the sky's parts are published
 * (`skySchema.ts`). The pass's own numbers are the objects' defaults'
 * (`OBJECT_DEFAULTS_SCHEMA.fields.Bloom`); a part's picture — the convolution's kernel, the dirt
 * mask's image — is data a host gives, no setting, and the dirt mask's tint is its own colour.
 */
import type { JsonSchemaProperty } from './types.ts'
import { ruleProperties } from './settingProperties.ts'
import { BLOOM_CONVOLUTION_MEANINGS, BLOOM_DIRT_MEANINGS } from './bloomMeanings.ts'
import { BLOOM_CONVOLUTION_RULES } from '../contracts/bloomConvolutionOptions.ts'
import { BLOOM_DIRT_RULES } from '../contracts/bloomDirtOptions.ts'

/** The bloom pass's parts, each an object of its settings. Built by a call marked pure: a bundle
 *  that never reads it drops it and its meanings. */
export const BLOOM_SCHEMA = /* @__PURE__ */ (() =>
  ({
    /** The convolution's settings, read while the bloom's method is `'convolution'`. */
    convolution: {
      type: 'object',
      properties: ruleProperties(BLOOM_CONVOLUTION_RULES, BLOOM_CONVOLUTION_MEANINGS),
      description:
        "The settings of the bloom made by a convolution, read while the bloom's method is 'convolution': the image spread by a kernel through a Fourier transform, the kernel a picture the host gives (no setting).",
    },
    /** The dirt mask's settings. */
    dirtMask: {
      type: 'object',
      properties: ruleProperties(BLOOM_DIRT_RULES, BLOOM_DIRT_MEANINGS),
      description:
        "The settings of the dirt mask of the bloom's glow, whichever method makes it: a picture of a lens's smudges, which the host gives (no setting), shown only where light spills over it.",
    },
  }) as const satisfies Readonly<Record<string, JsonSchemaProperty>>)()
