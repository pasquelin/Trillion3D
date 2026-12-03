// The passes as the tests read them from the declarations alone, no source read: the families the
// label module declares (`passLabels.ts`: passes filed by the prefix their labels open with) and the
// passes declared one by one. The labels the engine's sources give a family's passes are read by one
// test file alone, `../../../modules/stats/passFamilies.test.ts` (`passSites.fixture.ts`: the whole tree parsed, once a
// test run) — no list of a family's labels is kept by hand.
import * as labels from './passLabels.ts'
import { MIPS_PASSES } from '../../../materials/texture/mipsPass.ts'
import { DEFORMATION_PASSES } from '../../../modules/deformation/labels/engine.ts'

/** Every family, the paged shadow maps' first. */
export const FAMILIES = [
  labels.PAGED_SHADOW_PASSES,
  ...labels.OTHER_PASS_FAMILIES,
  ...labels.MATERIAL_DETAIL_FAMILIES,
]

/** The passes declared one by one, each label module's: their own row, whatever prefix they open
 *  with. */
export const DECLARED_PASSES = [...labels.ENGINE_PASSES, ...MIPS_PASSES, ...DEFORMATION_PASSES]

const DECLARED = new Set(DECLARED_PASSES.map((pass) => pass.label))

/** Whether `label` is one of a family's: it opens with a family's prefix and is no pass declared
 *  alone. */
export const ofFamily = (label: string) =>
  !DECLARED.has(label) && FAMILIES.some((family) => label.startsWith(family.prefix))
