import { Vector3 } from '../../../../../sdk-core/src/world/math/vector3.ts'
import type { CanvasPoint } from '../raycast.ts'

/** The world's ray under a canvas point (`world.raycast`): what it meets, or none. */
type PointerProbe = (at: CanvasPoint) => Promise<{ point: Vector3 } | null>

/** What the pointer pivot reads and writes of `world.controls`. */
type PivotControls = { pivotAtPointer: boolean; pivot: Vector3 | null }

/**
 * THE PIVOT UNDER THE POINTER AT ITS PRESS (`world.controls.pivotAtPointer`). WebGPU answers a ray only once the GPU has traced it and
 * its result has been read back (`world.raycast`, a frame or so later): no query can answer at the press itself. So the answer is made
 * ready before the press: while the pointer moves over the canvas with no button held, the world is asked what lies under it — one ray in
 * flight, the last place asked again once it answers — and a press sets the orbit's `pivot` to the last answer at once, the point under
 * the pointer, or `null` (the target) over nothing. Nothing is asked while the setting is off, the pointer still or a button held.
 * Returns what stops it.
 */
export function trackPointerPivot(
  surface: HTMLElement,
  controls: PivotControls,
  probe: PointerProbe,
) {
  const asked: CanvasPoint = { x: 0, y: 0 }
  const hit = new Vector3()
  let asking = false,
    again = false,
    found = false
  const ask = () => {
    if (asking) return void (again = true)
    asking = true
    probe({ x: asked.x, y: asked.y })
      .then(
        (answer) => {
          found = !!answer
          if (answer) hit.copy(answer.point)
        },
        () => void (found = false),
      )
      .finally(() => {
        asking = false
        if (again) {
          again = false
          ask()
        }
      })
  }
  const hover = (event: PointerEvent) => {
    if (!controls.pivotAtPointer || event.buttons !== 0) return
    asked.x = event.offsetX
    asked.y = event.offsetY
    ask()
  }
  // Heard before the controller's own press: the turn it starts reads the pivot set here.
  const press = () => {
    if (controls.pivotAtPointer) controls.pivot = found ? hit.clone() : null
  }
  surface.addEventListener('pointermove', hover)
  surface.addEventListener('pointerdown', press, true)
  return () => {
    surface.removeEventListener('pointermove', hover)
    surface.removeEventListener('pointerdown', press, true)
  }
}
