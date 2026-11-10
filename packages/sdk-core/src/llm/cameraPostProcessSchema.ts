/**
 * The schema of a camera's post-process settings (`Camera.postProcessSettings`): each field it may
 * set, with the family of the world's settings it belongs to, how a weight under 1 takes it, and
 * the world's setting's own kind, default, bounds and meaning (`EXPLORER_OPTIONS_SCHEMA`) — the
 * vignette and sharpening with theirs. Built by a call marked pure: a bundle that never reads the
 * schema drops it.
 */
import type { JsonSchemaProperty } from './types.ts'
import { EXPLORER_OPTIONS_SCHEMA } from './explorerOptionsSchema.ts'
import {
  cameraPostBlendsWhole,
  cameraPostFamilies,
  cameraPostRules,
} from '../world/camera/postProcess.ts'
import { SHARPEN_MOST } from '../contracts/filmOptions.ts'
import { DEFAULT_VIGNETTE } from '../scene/core/environment.ts'

/** One field a camera's post-process may set. */
export interface CameraPostProcessFieldSchema {
  /** The family of the world's settings it belongs to (`WORLD_SETTINGS_SCHEMA`), `'display'` for
   *  the vignette and sharpening (`world.vignette`, `world.sharpness`). */
  readonly family: string
  /** How the camera's weight (`postProcessBlendWeight`) takes it: `'lerp'`, that share of the way
   *  from the world's value to the camera's (Unreal's `LERP_PP`); `'set'`, the camera's whole once
   *  the weight is above 0 (`SET_PP`). */
  readonly blend: 'lerp' | 'set'
  /** Its kind, default, bounds or names, and meaning: the world's setting's. */
  readonly property: JsonSchemaProperty
}

/** The vignette's and sharpening's schema, which the world holds beside its settings. */
const DISPLAY: Readonly<Record<string, JsonSchemaProperty>> = {
  vignette: {
    type: 'number',
    minimum: 0,
    default: DEFAULT_VIGNETTE,
    description:
      "The vignette's strength, as world.vignette sets it: the lit image darkens toward its corners after its exposure and before its curve, 0 none, 1 strong.",
  },
  sharpness: {
    type: 'number',
    minimum: 0,
    maximum: SHARPEN_MOST,
    default: 0,
    description:
      "The tonemapper's sharpening, as world.sharpness sets it: 0 none, up to 10, before the curve.",
  },
}

/** Every field a camera's post-process may set, by name. */
export const CAMERA_POST_PROCESS_SCHEMA: Readonly<Record<string, CameraPostProcessFieldSchema>> =
  /* @__PURE__ */ (() => {
    const rules = cameraPostRules(),
      families = cameraPostFamilies()
    return Object.fromEntries(
      Object.entries(rules).map(([field, rule]) => [
        field,
        {
          family: families[field]!,
          blend: cameraPostBlendsWhole(field, rule) ? 'set' : 'lerp',
          property: DISPLAY[field] ?? EXPLORER_OPTIONS_SCHEMA.properties[field]!,
        },
      ]),
    )
  })()
