import { EngineError } from '../../../../../sdk-core/src/contracts/cache.ts'
import { refusal, type Refuse } from '../../../../../sdk-core/src/contracts/nameMatch.ts'
import type { Avatar, AvatarTarget } from '../../../modules/avatar/engine.ts'
import {
  channelIndex,
  type CollisionChannel,
} from '../../../../../sdk-core/src/physics/body/engine.ts'
import type { ArmCameraSettings } from '../../../../../sdk-core/src/collision/armCameraSettings.ts'
import { ARM_CAMERA_RULES } from '../../../../../sdk-core/src/collision/armCameraDefaults.ts'
import {
  settingFits,
  settingTakes,
  type SettingRule,
} from '../../../../../sdk-core/src/contracts/settingRules.ts'

/** The arm camera's points: `[x, y, z]` metres, `armPivot` also `null`. */
const POINTS: Readonly<Partial<Record<keyof ArmCameraSettings, boolean>>> = {
  armOffset: false,
  armTargetOffset: false,
  armPivot: true,
}

/** Refuses `value` as the point `name` (`POINTS`): three finite numbers, or `null` where it may be. */
function checkPoint(name: string, value: unknown, refuse: Refuse) {
  if (value === null && POINTS[name as keyof ArmCameraSettings]) return
  const point = value as ArrayLike<unknown> | null | undefined
  const finite =
    typeof point === 'object' &&
    point !== null &&
    point.length === 3 &&
    Number.isFinite(point[0]) &&
    Number.isFinite(point[1]) &&
    Number.isFinite(point[2])
  if (!finite) refuse(`${name} must be three finite numbers [x, y, z], got ${String(value)}`)
}

/** A check of one of the arm's settings: refuses `value` by name, or takes it. */
type ArmCheck = (value: unknown, refuse: Refuse) => void

/** Holds the arm's number `rule` names to it: anything it does not take — below its bound, not
 *  finite, not a number — refused by name. */
const numberCheck =
  (rule: SettingRule): ArmCheck =>
  (value, refuse) => {
    if (!settingFits(rule, value))
      refuse(`${rule.field} must be ${settingTakes(rule)}, got ${String(value)}`)
  }

/** The arm's numbers held to their rules (`ARM_CAMERA_RULES`), the bounds the LLM kit publishes of
 *  them, one table: a length, the probe's radius and the lags' speeds and distance of at least 0, a
 *  lag's sub-step of at least 1/200 s. */
const NUMBER_CHECKS = Object.fromEntries(
  Object.values(ARM_CAMERA_RULES).map((rule) => [rule.field, numberCheck(rule)] as const),
)

/** The arm's settings a write is checked for before anything takes them, each refused by name: what
 *  a frame reads where a wrong value would throw far from the write — a point that is none, a parent
 *  that is not a node, a probe channel that is no channel (`COLLISION_CHANNEL`) —, and a number past
 *  the bound the arm publishes (`NUMBER_CHECKS`). */
export const ARM_CHECKS: Readonly<Partial<Record<keyof ArmCameraSettings, ArmCheck>>> = {
  ...NUMBER_CHECKS,
  armOffset: (value, refuse) => checkPoint('armOffset', value, refuse),
  armTargetOffset: (value, refuse) => checkPoint('armTargetOffset', value, refuse),
  armPivot: (value, refuse) => checkPoint('armPivot', value, refuse),
  armParent(value, refuse) {
    const node = value as { updateWorldMatrix?: unknown } | null
    if (node !== null && typeof node?.updateWorldMatrix !== 'function')
      refuse(`armParent must be a node of the scene or null, got ${String(value)}`)
  },
  armProbeChannel: (channel) => void channelIndex(channel as CollisionChannel),
}

/** `value` as the arm keeps setting `name`: a point as a frozen copy — a page's later writes into its
 *  own array never reach an arm whose plan was worked out at the write (`ArmCamera.heard`) —, any
 *  other as given. */
export const keptArmValue = (name: string, value: unknown) =>
  name in POINTS && value !== null ? Object.freeze(Array.from(value as ArrayLike<number>)) : value

/** How `possess` refuses a setting of an avatar's arm (`Avatar.arm`), as a write of it is refused. */
const refuseArm = refusal('world.controls.possess')

/** `NO_AVATAR`: the `'avatar'` controls asked for with no avatar in hand. */
export const noAvatar = () =>
  new EngineError(
    'NO_AVATAR',
    "world.controls: 'avatar' follows the avatar world.controls.possess(avatar) takes — possess one.",
  )

/** Refuses with `INVALID_AVATAR` what `possess` cannot take: neither `'character'` nor an object with
 *  a `body` to follow; and an arm a write would refuse — with `COLLISION_CHANNEL` one whose probe
 *  sweeps in no channel. Checked by the core at the call, the avatar family on its way or not, so a
 *  refusal reaches the call that made it. */
export function checkTarget(target: unknown): asserts target is AvatarTarget {
  if (target === 'character') return
  const avatar = target as Partial<Avatar> | null
  if (typeof avatar?.body?.updateWorldMatrix !== 'function')
    throw new EngineError(
      'INVALID_AVATAR',
      `world.controls.possess takes 'character' or an avatar whose body is a node of the scene, got ${String(target)}`,
    )
  // Each setting its arm gives (`Avatar.arm`) checked as a write of it is; left out, the default.
  for (const [name, value] of Object.entries(avatar.arm ?? {}))
    if (value !== undefined) ARM_CHECKS[name as keyof ArmCameraSettings]?.(value, refuseArm)
}
