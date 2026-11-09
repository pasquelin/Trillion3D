// The cine camera's lens fields and focus methods, apart from the camera itself: the tables the
// camera checks its writes by (`cineCamera.ts`) and the schema the editor reads publishes
// (`../../../llm/cineCameraSchema.ts`), with nothing else to import.

/**
 * The lens' fields, each with Unreal's default and the range the camera takes: the current focal
 * length and aperture, the manual focus (metres, Unreal's 100 000 cm), the filmback (Unreal's
 * default "16:9 Digital Film", millimetres), the lens' limits (its "Universal Zoom" preset: the
 * nearest focus in millimetres), the anamorphic squeeze, the diaphragm's blades and the crop's
 * aspect ratio (0 for none). The bounds are those the depth of field pass takes, where it reads one.
 */
export const CINE_CAMERA_FIELDS = {
  focalLength: { default: 35, minimum: 0.001 },
  aperture: { default: 2.8, minimum: 1, maximum: 32 },
  focusDistance: { default: 1000, minimum: 0 },
  sensorWidth: { default: 23.76, minimum: 0.1 },
  sensorHeight: { default: 13.365, minimum: 0.001 },
  minFocalLength: { default: 4, minimum: 0.001 },
  maxFocalLength: { default: 1000, minimum: 0.001 },
  minFStop: { default: 1.2, minimum: 1, maximum: 32 },
  maxFStop: { default: 22, minimum: 1, maximum: 32 },
  minimumFocusDistance: { default: 15, minimum: 0 },
  squeezeFactor: { default: 1, minimum: 1, maximum: 2 },
  bladeCount: { default: 7, minimum: 4, maximum: 16, integer: true },
  cropAspectRatio: { default: 0, minimum: 0 },
} as const
/** A lens field (`CINE_CAMERA_FIELDS`). */
export type CineLensField = keyof typeof CINE_CAMERA_FIELDS

/** What the camera hands its depth of field pass: nothing (`'doNotOverride'`), its manual focus
 *  and its lens (`'manual'`, the default), or a focus of 0, the pass off (`'disable'`) — Unreal's
 *  `ECameraFocusMethod` but its tracking. */
export const FOCUS_METHODS = ['doNotOverride', 'manual', 'disable'] as const
/** A focus method (`FOCUS_METHODS`). */
export type FocusMethod = (typeof FOCUS_METHODS)[number]
