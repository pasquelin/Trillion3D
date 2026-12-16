// A click told from a drag, as the site's kit tells it: a still press of the main button by the
// first finger clicks; a drag, another button or another finger does not.
import test from 'node:test'
import assert from 'node:assert/strict'
import { camera } from '../../packages/sdk-core/src/world/camera/index.ts'
import { onClick, pointerOnPlane, type Press } from './pointer.ts'

/** A canvas whose listeners a test calls by hand. */
function canvas() {
  const listeners = new Map<string, (event: Press) => void>()
  return {
    addEventListener: (type: string, listener: (event: Press) => void) =>
      void listeners.set(type, listener),
    press(type: 'pointerdown' | 'pointerup', at: [number, number], more: Partial<Press> = {}) {
      listeners.get(type)!({ offsetX: at[0], offsetY: at[1], isPrimary: true, button: 0, ...more })
    },
  }
}

type Presses = Parameters<ReturnType<typeof canvas>['press']>[]

for (const [name, presses, clicked] of [
  [
    'a still press clicks, a drag past the slop does not',
    [
      ['pointerdown', [10, 10]],
      ['pointerup', [12, 12]],
      ['pointerdown', [10, 10]],
      ['pointerup', [14, 10]],
    ],
    [12],
  ],
  [
    'another button, or another finger’s release, clicks nothing',
    [
      ['pointerdown', [5, 5], { button: 2 }],
      ['pointerup', [5, 5]],
      ['pointerdown', [5, 5]],
      ['pointerup', [5, 5], { isPrimary: false }],
      ['pointerup', [5, 5]],
    ],
    [],
  ],
] as [string, Presses, number[]][])
  test(name, () => {
    const view = canvas(),
      clicks: number[] = []
    onClick(view, (event) => void clicks.push(event.offsetX))
    for (const press of presses) view.press(...press)
    assert.deepEqual(clicks, clicked)
  })

test("the pointer meets the ground where the site's kit finds it: the camera's ray through its point on the canvas's box, stopped by the plane", () => {
  // A camera 10 m up looking straight down, a 200 × 100 box over a 400 × 200 drawing buffer.
  const eye = camera.perspective({ fov: 90 })
  eye.set({ position: [3, 10, 4], target: [3, 0, 4] })
  eye.updateMatrixWorld()
  const world = {
    canvas: {
      width: 400,
      height: 200,
      getBoundingClientRect: () => ({ left: 50, top: 20, width: 200, height: 100 }),
    },
    camera: eye,
  }
  const at = (x: number, y: number, height?: number) =>
    pointerOnPlane(world, { clientX: x, clientY: y }, height)
  assert.deepEqual(
    at(150, 70)?.map((v) => +v.toFixed(9)),
    [3, 4],
    'the box centre lands under the eye',
  )
  assert.ok(at(250, 70)![0] > 3, 'the right edge lands to its right')
  assert.equal(at(150, 70, 12), null, 'a plane above the eye is behind it')
  const flat = {
    ...world,
    canvas: {
      ...world.canvas,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }),
    },
  }
  assert.equal(pointerOnPlane(flat, { clientX: 0, clientY: 0 }), null, 'no box, no ray')
})
