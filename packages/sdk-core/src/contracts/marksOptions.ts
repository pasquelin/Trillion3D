import { DEG2RAD, HALF_PI } from '../../../math/src/constants.ts'
import {
  belowSetting,
  contextReader,
  integerSetting,
  nonNegativeSetting,
  numberSetting,
  positiveSetting,
  rulesOf,
  type SettingOptions,
} from './settingRules.ts'

/** The most nodes the tyre marks hold: their copy on the GPU, 48 bytes a node, stays within the
 *  128 MiB a storage binding is granted on every device (`maxStorageBufferBindingSize`), and a
 *  node's previous one, its index, is held exactly by a 32-bit float (`MARK_NODE.previous`). */
const MAX_MARK_NODES = 1 << 21

/** An angle in radians short of a right one, above 0. */
const ANGLE = 'an angle in radians above 0 and below π/2'

/**
 * THE TYRE MARKS' SETTINGS (`../modules/marks/`, `world.marks`): the rubber a sliding tyre leaves
 * and the print a loaded one presses into soft ground, laid as strips of nodes in one ring
 * (`marksCapacity` nodes, the oldest written over and faded out before), each node faded by its age
 * (full for `marksLifetime − marksFadeTime` seconds of the world's clock, gone at `marksLifetime`).
 * The rubber pulls the ground's base colour toward `marksRubberColor` and its roughness toward
 * `marksRubberRoughness`, at most by `marksMaxOpacity`, on the opaque surfaces within
 * `marksThickness` metres of the strip's plane whose normal is within `marksMaxSurfaceAngle` of the
 * ground's. A strip lays a node every `marksSegmentLength` metres, or sooner where it turns by more
 * than `marksTurnAngle`. Run-time settings, as `./settingRules.ts` says, read live; the quality
 * levels write none of them. The marks module (`world.modules`, `marks`, on by default) is a switch
 * over them: off, no mark is laid nor drawn, whatever these say.
 */
export const MARKS_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Nodes the marks hold at most, every vehicle's together: past it the oldest are written
     *  over, faded out over the last sixteenth of the ring first. A new value clears the marks.
     *  Takes a whole number from 1 to 2 097 152. @defaultValue 20000 */
    marksCapacity: integerSetting('marksCapacity', 20000, [1, MAX_MARK_NODES]),
    /** Seconds of the world's clock a node is drawn for: none past it. Takes a finite number
     *  above 0. @defaultValue 300 @unit seconds */
    marksLifetime: positiveSetting('marksLifetime', 300),
    /** Seconds before the end of its lifetime over which a node fades out; 0 cuts it off at once.
     *  Takes a finite number of at least 0. @defaultValue 60 @unit seconds */
    marksFadeTime: nonNegativeSetting('marksFadeTime', 60),
    /** Linear reflectance of the rubber a mark leaves, grey: what the ground's base colour is
     *  pulled toward. Takes a number from 0 to 1. @defaultValue 0.02 */
    marksRubberColor: numberSetting('marksRubberColor', 0.02, [0, 1]),
    /** Roughness of the rubber a mark leaves: what the ground's roughness is pulled toward, its
     *  metalness toward 0. Takes a number from 0 to 1. @defaultValue 0.55 */
    marksRubberRoughness: numberSetting('marksRubberRoughness', 0.55, [0, 1]),
    /** The most a mark covers the ground with: a tyre sliding at its fullest on its rest load, on
     *  a ground that keeps all its rubber (`rubber` 1), lays this much. Takes a number from 0 to
     *  1. @defaultValue 0.85 */
    marksMaxOpacity: numberSetting('marksMaxOpacity', 0.85, [0, 1]),
    /** Metres a surface may stand above or below a strip's plane and still take its mark: a kerb
     *  or a bump within it is marked, a car's underbody above it is not. Takes a finite number
     *  above 0. @defaultValue 0.15 @unit metres */
    marksThickness: positiveSetting('marksThickness', 0.15),
    /** The most a surface's normal may turn from the ground's and still take a mark, radians: the
     *  tyre's own tread and the sides of what stands on the road are left bare. 60° (π/3) by
     *  default. @defaultValue 1.0471975511965976 @unit radians */
    marksMaxSurfaceAngle: belowSetting('marksMaxSurfaceAngle', 60 * DEG2RAD, HALF_PI, ANGLE, true),
    /** Metres a strip goes between two nodes, at most, on a straight line. Takes a finite number
     *  above 0. @defaultValue 0.25 @unit metres */
    marksSegmentLength: positiveSetting('marksSegmentLength', 0.25),
    /** The turn of a strip past which it lays a node before `marksSegmentLength`, radians: a
     *  drift's curve is drawn round. 8° by default. @defaultValue 0.13962634015954636
     *  @unit radians */
    marksTurnAngle: belowSetting('marksTurnAngle', 8 * DEG2RAD, HALF_PI, ANGLE, true),
  }))()

/** The field of one setting of the tyre marks. */
export type MarksField = keyof typeof MARKS_RULES
/** The tyre marks' settings as a host writes them, by their fields: each its value, or nothing for
 *  its default. */
export type MarksOptions = SettingOptions<typeof MARKS_RULES>
/** A setting of the tyre marks read from a runtime's context, by its field. */
export const readMarksSetting = /* @__PURE__ */ contextReader(MARKS_RULES)
