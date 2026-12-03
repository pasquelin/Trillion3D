import { UNCLASSIFIED } from '../../../../../../sdk-core/src/diagnostic/frameTime.ts'
import {
  WEBGPU_STAGE_GROUPS,
  WEBGPU_STAGES,
  type StageGroup,
} from '../../../../diagnostic/time/stage/passDeclaration.ts'

/** A stage's group as the panel reads it: the engine's (`StageGroup`), or `other` for a stage this
 *  build does not name. */
type PanelStageGroup = StageGroup | 'other'

/** Each group's hue on the frame's diagram, in the order the groups are read (the pipeline's, by
 *  their first stage), a grey for the work apart and the unknown; a group the engine adds is a
 *  type error here until it is given its hue and place. */
const HUES: Readonly<Record<PanelStageGroup, number | null>> = {
  scene: 290,
  cut: 175,
  commands: 230,
  surfaces: 205,
  light: 40,
  image: 140,
  apart: null,
  other: null,
}

/** The group of the stage `stage`, as the engine declares it beside the stage
 *  (`WEBGPU_STAGE_GROUPS`); the passes no stage declares (`UNCLASSIFIED`) stand apart, a stage
 *  this build does not name is `other`. */
export const stageGroupOf = (stage: string): PanelStageGroup =>
  stage === UNCLASSIFIED
    ? 'apart'
    : ((WEBGPU_STAGE_GROUPS as Readonly<Record<string, StageGroup | undefined>>)[stage] ?? 'other')

/** The groups in their order, `other` last. */
export const STAGE_GROUP_IDS = Object.keys(HUES) as readonly PanelStageGroup[]

/** Each stage's place among its group's, in the pipeline's order: made once. */
const STEPS = new Map(
  [...WEBGPU_STAGES, UNCLASSIFIED].map((stage, at, all) => {
    const group = stageGroupOf(stage)
    return [stage, all.slice(0, at).filter((one) => stageGroupOf(one) === group).length] as const
  }),
)

/** The colour of `stage` on the frame's diagram: its group's hue, each stage of a group a step
 *  lighter than the one before it, so neighbours of one group stay apart; grey for the work apart. */
export function stageColour(stage: string) {
  const hue = HUES[stageGroupOf(stage)]
  const step = (STEPS.get(stage) ?? 0) % 4
  return hue === null ? `hsl(220 8% ${38 + step * 8}%)` : `hsl(${hue} 62% ${44 + step * 8}%)`
}
