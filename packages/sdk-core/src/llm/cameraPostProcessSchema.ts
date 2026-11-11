/**
 * The schema of a camera's post-process settings (`Camera.postProcessSettings`): each field it may
 * set, with the family of the world's settings it belongs to, how a weight under 1 takes it, and
 * the world's setting's own kind, default, bounds, meaning and unit (`WORLD_SETTINGS_SCHEMA`) — the
 * vignette and sharpening with theirs. Built by a call marked pure: a bundle that never reads the
 * schema drops it.
 */
import type { JsonSchemaProperty } from './types.ts'
import { WORLD_SETTINGS_SCHEMA } from './worldSettingsSchema.ts'
import {
  cameraPostBlendsWhole,
  cameraPostFamilies,
  cameraPostRules,
} from '../world/camera/postProcess.ts'
import { ruleProperties } from './settingProperties.ts'

/** One field a camera's post-process may set. */
export interface CameraPostProcessFieldSchema {
  /** The family of the world's settings it belongs to (`WORLD_SETTINGS_SCHEMA`), `'display'` for
   *  the vignette and sharpening (`world.vignette`, `world.sharpness`). */
  readonly family: string
  /** How the camera's weight (`postProcessBlendWeight`) takes it: `'lerp'`, that share of the way
   *  from the world's value to the camera's (Unreal's `LERP_PP`); `'set'`, the camera's whole once
   *  the weight is above 0 (`SET_PP`). */
  readonly blend: 'lerp' | 'set'
  /** Its kind, default, bounds or names, meaning and unit: the world's setting's. */
  readonly property: JsonSchemaProperty
}

/** What the vignette and sharpening mean, as `world.vignette` and `world.sharpness` set them. */
const DISPLAY_MEANINGS = {
  vignette:
    "The vignette's strength, as world.vignette sets it: the lit image darkens toward its corners after its exposure and before its curve, 0 none, 1 strong.",
  sharpness:
    "The tonemapper's sharpening, as world.sharpness sets it: 0 none, up to 10, before the curve.",
}

/** Every field a camera's post-process may set, by name. */
export const CAMERA_POST_PROCESS_SCHEMA: Readonly<Record<string, CameraPostProcessFieldSchema>> =
  /* @__PURE__ */ (() => {
    const rules = cameraPostRules(),
      families = cameraPostFamilies()
    const display = ruleProperties(
      { vignette: rules.vignette!, sharpness: rules.sharpness! },
      DISPLAY_MEANINGS,
    )
    return Object.fromEntries(
      Object.entries(rules).map(([field, rule]) => [
        field,
        {
          family: families[field]!,
          blend: cameraPostBlendsWhole(field, rule) ? 'set' : 'lerp',
          property:
            display[field as keyof typeof display] ?? WORLD_SETTINGS_SCHEMA[field]!.property,
        },
      ]),
    )
  })()
