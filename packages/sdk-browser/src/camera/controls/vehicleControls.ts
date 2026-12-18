import { controllerState, createControlBase } from './base.ts'
import { ADVANCE_ARROW_KEYS, axisOf, heldAny, STRAFE_ARROW_KEYS, trackKeys } from './input.ts'
import { controlPose } from './pose.ts'
import type {
  VehicleDriver,
  VehicleInput,
} from '../../../../sdk-core/src/physics/vehicle/engine.ts'
import type { CameraControlBase, ControlCamera } from './types.ts'

/**
 * A VEHICLE'S PEDALS AND WHEEL on the keyboard, by `KeyboardEvent.code` so every layout plays the
 * same keys: W or the up arrow is the accelerator, S or the down arrow the brake, A/D or the side
 * arrows the wheel, Space the handbrake. Keys are all or nothing, so each is 0 or 1: the vehicle
 * presses its pedals and turns its wheel toward them as a foot and a hand would (its `pedalTime`,
 * `steerTime` and `centreTime`), so a key tapped presses part way. The input is
 * handed to `vehicle` each time it changes, never polled: a vehicle held still costs nothing. The
 * controls do not move the camera: a vehicle possessed as an avatar (`world.controls.possess`) has its
 * camera on its arm camera (`../../modules/avatar/avatarControls.ts`); else a page follows the vehicle
 * in `world.beforeFrame`, which reads the pose the frame draws (`session/world/frames/frames.ts`),
 * never after the frame, a frame late.
 */
export interface VehicleCameraControls extends CameraControlBase {
  /**
   * What the keys drive. `world.controls` never runs these controls without one (`NO_VEHICLE`);
   * made alone, `null` drives nothing. A vehicle set here hears the keys held now at once; the
   * one it replaces, like the one in place when the controls are disposed or paused, hears its
   * keys let go.
   */
  vehicle: VehicleDriver | null
}

const HANDBRAKE = 'Space'

/** The pedals and the wheel the keys held (`KeyboardEvent.code`) ask for: W or the up arrow the
 *  accelerator, S or the down arrow the brake, the side keys the wheel, Space the handbrake. */
export function readPedals(input: VehicleInput, keys: Set<string>) {
  input.throttle = heldAny(keys, ADVANCE_ARROW_KEYS[0]) ? 1 : 0
  input.brake = heldAny(keys, ADVANCE_ARROW_KEYS[1]) ? 1 : 0
  input.steer = axisOf(keys, STRAFE_ARROW_KEYS[0], STRAFE_ARROW_KEYS[1])
  input.handbrake = keys.has(HANDBRAKE)
}

/** Every key let go. */
const RELEASED: Readonly<VehicleInput> = { throttle: 0, brake: 0, steer: 0, handbrake: false }

/** What a controller drives: its vehicle and the input its keys write. */
type Driving = { vehicle: VehicleDriver | null; readonly input: VehicleInput }

/** Each controller's driving (`VEHICLE_READS`). */
const drivings = controllerState<Driving>()

/** A vehicle let go of hears its keys released, unless none was held. */
function release({ vehicle, input }: Driving) {
  if (input.throttle || input.brake || input.steer || input.handbrake)
    vehicle?.drive({ ...RELEASED })
}

/** The vehicle a controller drives, by functions made once for every controller and reading its
 *  driving (`controllerState`). */
const VEHICLE_READS: PropertyDescriptorMap = {
  vehicle: {
    get(this: object) {
      return drivings.of(this).vehicle
    },
    set(this: object, next: VehicleDriver | null) {
      const driving = drivings.of(this)
      if (next === driving.vehicle) return
      release(driving)
      driving.vehicle = next
      next?.drive(driving.input)
    },
    enumerable: true,
    configurable: true,
  },
}

export function createVehicleCameraControls(
  camera: ControlCamera,
  surface: HTMLElement,
): VehicleCameraControls {
  const base = createControlBase(),
    input: VehicleInput = { ...RELEASED },
    driving: Driving = { vehicle: null, input }
  const made: Omit<VehicleCameraControls, 'vehicle'> = {
    ...base.api,
    object: controlPose(camera).object,
  }
  const api = Object.defineProperties(made, VEHICLE_READS) as VehicleCameraControls
  drivings.bind(api, driving)
  base.undo(() => release(driving))
  const keys = trackKeys(
    surface,
    base,
    () => {
      readPedals(input, keys)
      driving.vehicle?.drive(input)
    },
    [STRAFE_ARROW_KEYS, ADVANCE_ARROW_KEYS, [HANDBRAKE]],
  )
  return api
}
