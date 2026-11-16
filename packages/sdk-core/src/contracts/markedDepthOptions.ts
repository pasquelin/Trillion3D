import {
  flagSetting as flag,
  integerSetting as integer,
  rulesOf,
  contextReader,
  type SettingOptions,
} from './settingRules.ts'

/**
 * The run-time settings of the marked depth: a second depth of the view (and a stencil beside it) that holds only the objects which ask
 * for it (`Object3D.renderMarkedDepth`), whatever stands in front of them, for an outline or a post-process material to read against
 * the scene's depth. Run-time settings, as `./settingRules.ts` says; the quality levels write none of them.
 *
 * `markedDepth` picks the feature: 0 off, 1 on with the targets made when an object asks and let go after, 2 on with the targets kept
 * once made, 3 as 2 with the stencil written too (each object's `markedDepthStencilValue`, 0 to 255, through its
 * `markedDepthStencilWriteMask`). `markedDepthTemporalAAJitter` (true) keeps the temporal jitter of the view in its
 * projection; off, the marked depth is drawn without it, steady. The reference's order of the pass and its fast clear have no
 * setting here: the marked depth is a view of its own, drawn before the main view's, and WebGPU clears by no fast path.
 */
export const MARKED_DEPTH_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether the marked depth is drawn, a whole number from 0 to 3 (1 by default): 0 off, 1 on
     *  with its targets made when an object sets renderMarkedDepth and let go after, 2 on with its
     *  targets kept once made, 3 as 2 with the stencil written too (the objects'
     *  markedDepthStencilValue through their markedDepthStencilWriteMask). Takes a whole number
     *  from 0 to 3. @defaultValue 1 */
    markedDepth: integer('markedDepth', 1, [0, 3]),
    /** Whether the marked depth keeps the temporal jitter of the view; true by default.
     *  @defaultValue true */
    markedDepthTemporalAAJitter: flag('markedDepthTemporalAAJitter', true),
  }))()

/** The marked depth setting `field` of a runtime's context (`contextReader`): its default where the context holds none. */
export const readMarkedDepthSetting = /* @__PURE__ */ contextReader(MARKED_DEPTH_RULES)
/** The field of one setting of the marked depth. */
export type MarkedDepthField = keyof typeof MARKED_DEPTH_RULES
/** The marked depth's settings as a host writes them, by their fields: each its value, or nothing for its default. */
export type MarkedDepthOptions = SettingOptions<typeof MARKED_DEPTH_RULES>

/** Whether mode `mode` of `markedDepth` writes a stencil (the reference's 3). */
export const markedDepthWritesStencil = (mode: number) => mode === 3
