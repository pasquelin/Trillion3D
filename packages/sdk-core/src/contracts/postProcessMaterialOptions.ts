import { flagSetting as flag, rulesOf, contextReader, type SettingOptions } from './settingRules.ts'

/**
 * The run-time settings of the post-process materials (`material.postProcess`, joined to the image by
 * `world.effects.blendables`). Run-time settings, as `./settingRules.ts` says; the quality levels write none of them.
 *
 * `postProcessMaterials` (true) is the show flag of the materials: off, the image is the one without them.
 * `postProcessDisableMaterials` (false) turns them off whatever the show flag says. `postProcessPermitStencilTest` (true)
 * lets a material draw only the pixels its stencil test passes (`enableStencilTest`); off, it draws them all.
 * `postProcessPermitBlendModes` (true) lets a material that outputs alpha blend by it; off, it replaces the pixel.
 */
export const POST_PROCESS_MATERIAL_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether the post-process materials the image holds (world.effects.blendables) are drawn;
     *  true by default. @defaultValue true */
    postProcessMaterials: flag('postProcessMaterials', true),
    /** Turns every post-process material off whatever postProcessMaterials says; false by default.
     *  @defaultValue false */
    postProcessDisableMaterials: flag('postProcessDisableMaterials', false),
    /** Whether a post-process material with enableStencilTest draws only the pixels whose custom
     *  stencil passes its comparison (it needs markedDepth 3); true by default. @defaultValue
     *  true */
    postProcessPermitStencilTest: flag('postProcessPermitStencilTest', true),
    /** Whether a post-process material with blendableOutputAlpha blends by its opacity output; true
     *  by default. @defaultValue true */
    postProcessPermitBlendModes: flag('postProcessPermitBlendModes', true),
  }))()

/** The post-process material setting `field` of a runtime's context (`contextReader`): its default where the context holds none. */
export const readPostProcessMaterialSetting = /* @__PURE__ */ contextReader(
  POST_PROCESS_MATERIAL_RULES,
)
/** The field of one setting of the post-process materials. */
export type PostProcessMaterialField = keyof typeof POST_PROCESS_MATERIAL_RULES
/** The post-process materials' settings as a host writes them. */
export type PostProcessMaterialOptions = SettingOptions<typeof POST_PROCESS_MATERIAL_RULES>
