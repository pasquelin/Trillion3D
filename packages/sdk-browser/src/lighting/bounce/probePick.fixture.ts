import { integrateShader } from '../../modules/bounce/kit.fixture.ts'

/** The integration's program the tests of a pixel's pick of its probes run (`spPickProbes`, `integrateWgsl.ts`): a gather of one,
 *  the integration at the image's size. */
export const PICK_CODE = integrateShader(1, 1, 0, [4, 2], false, false, 1, true)

/** What `spPickProbes` gives a pixel: its four probes' places in the atlas, their weights, whether any stands for it, whether
 *  its light is estimated from the probes round it. */
export type Picked = { atlas: number[][]; weights: number[]; valid: boolean; estimated: boolean }
