import { DEG2RAD } from '../../../../math/src/constants.ts'
import { nonNegativeSetting, numberSetting, rulesOf } from '../../contracts/settingRules.ts'
import type { SceneLight } from './contracts.ts'
import { validateRuledNumber } from './ruledFields.ts'
import { unused } from './validateBasics.ts'

/**
 * The barn doors of a rectangle light (`SceneLight`): four flaps hinged on the rectangle's edges, each `barnDoorLength` metres
 * long and opened `barnDoorAngle` degrees away from the face's normal, which shade the rectangle from the points they stand
 * between it and — a softbox's grid, a stage light's shutters. At 0 degrees the doors stand straight out and narrow the beam
 * the most; from `BARN_DOOR_FLAT_ANGLE` up they lie folded on the face's plane and shade nothing, a rect's default.
 */
export interface SceneLightBarnDoor {
  /** Rect only: the angle, in degrees from 0 to 90, its four barn doors open away from the face's
   *  normal (`SceneLight.barnDoorAngle`): the doors shade the face from the points they stand
   *  between it and, 0 narrowing the beam the most; from 88 up they lie flat and shade nothing.
   *  Takes a number from 0 to 90. @defaultValue 88 */
  barnDoorAngle?: number
  /** Rect only: the length of each barn door, in metres, at least 0 (`SceneLight.barnDoorLength`);
   *  0 shades nothing. Takes a finite number of at least 0. @defaultValue 0.2 */
  barnDoorLength?: number
}

/** The angle, in degrees, from which the doors lie on the face's plane and shade nothing: a rect's default. */
export const BARN_DOOR_FLAT_ANGLE = 88
/** The widest angle a door opens to. */
export const BARN_DOOR_MAX_ANGLE = 90
/** The length of a rect's doors when it names none, in metres. */
export const BARN_DOOR_DEFAULT_LENGTH = 0.2
/** The rules of a rect's doors (`lightNumberRules.ts`): an angle from 0 to `BARN_DOOR_MAX_ANGLE`
 *  degrees and a length of at least 0 metres. */
export const BARN_DOOR_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Rect only: the angle, in degrees from 0 to 90, its four barn doors open away from the face's
     *  normal (`SceneLight.barnDoorAngle`): the doors shade the face from the points they stand
     *  between it and, 0 narrowing the beam the most; from 88 up they lie flat and shade nothing.
     *  Takes a number from 0 to 90. @defaultValue 88 */
    barnDoorAngle: numberSetting('barnDoorAngle', BARN_DOOR_FLAT_ANGLE, [0, BARN_DOOR_MAX_ANGLE]),
    /** Rect only: the length of each barn door, in metres, at least 0
     *  (`SceneLight.barnDoorLength`); 0 shades nothing. Takes a finite number of at least 0.
     *  @defaultValue 0.2 */
    barnDoorLength: nonNegativeSetting('barnDoorLength', BARN_DOOR_DEFAULT_LENGTH),
  }))()

/** A rect's door angle in degrees: `BARN_DOOR_FLAT_ANGLE` when it names none. */
const barnDoorAngleOf = (light: Pick<SceneLight, 'barnDoorAngle'>) =>
  light.barnDoorAngle ?? BARN_DOOR_FLAT_ANGLE
/** A rect's door length in metres: `BARN_DOOR_DEFAULT_LENGTH` when it names none. */
export const barnDoorLengthOf = (light: Pick<SceneLight, 'barnDoorLength'>) =>
  light.barnDoorLength ?? BARN_DOOR_DEFAULT_LENGTH

/** The cosine of a rect's door angle as its lanes hold it (`LIGHT_FIELD.barnDoorCosine`): above 0 where the doors shade
 *  something — an angle under `BARN_DOOR_FLAT_ANGLE` and a length above 0 —, else 0, which the shaders read as none. */
export function barnDoorCosineOf(light: SceneLight) {
  const angle = barnDoorAngleOf(light)
  return light.kind === 'rect' && angle < BARN_DOOR_FLAT_ANGLE && barnDoorLengthOf(light) > 0
    ? Math.cos(angle * DEG2RAD)
    : 0
}

const FIELDS = ['barnDoorAngle', 'barnDoorLength'] as const

/** A sun, a point and a spot have no face to hinge a door on: the fields are refused, never accepted then ignored. */
export function refuseBarnDoor(light: SceneLight) {
  for (const field of FIELDS) unused(light, field, 'exists only for a rect')
}

/** A rect's doors, into `validated` where named: an angle from 0 to 90 degrees and a length of at least 0 metres. */
export function validateBarnDoor(light: SceneLight, validated: SceneLight) {
  validateRuledNumber(light, validated, BARN_DOOR_RULES.barnDoorAngle)
  validateRuledNumber(light, validated, BARN_DOOR_RULES.barnDoorLength)
}

/** Two lights whose doors open alike. */
export const sameBarnDoor = (a: SceneLight, b: SceneLight) =>
  barnDoorAngleOf(a) === barnDoorAngleOf(b) && barnDoorLengthOf(a) === barnDoorLengthOf(b)
