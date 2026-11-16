// The screen probes' WGSL texts of `ENGINE_SHADERS` that no other list holds (`lighting/bounce/screen`):
// the indirect light's words, with and without the bent normal, the integration of the overflow tiles of
// the closures past the first, and the build of the image's light changes the stages mark their hits by.
import { integrateShader, tileShader } from '../../lighting/bounce/screen/integratePassWgsl.ts'
import { indirectWordsProgram } from '../../lighting/bounce/screen/indirectWordsWgsl.ts'
import { lightChangesShader } from '../../lighting/bounce/screen/lightChangesWgsl.ts'

export const SCREEN_PROBE_SHADERS: Record<string, string> = {
  INDIRECT_WORDS: indirectWordsProgram(false),
  INDIRECT_WORDS_BENT: indirectWordsProgram(true),
  SCREEN_PROBE_TILE_OVERFLOW: tileShader(1, 0, [4, 4], true),
  SCREEN_PROBE_INTEGRATE_OVERFLOW: integrateShader(1, 1, 0, [4, 4], false, false, 1, true, true),
  SCREEN_PROBE_LIGHT_CHANGES: lightChangesShader([4, 4]),
}
