// A camera's projection, as Unreal's camera component holds its Projection Mode: switched live on the
// camera as it stands, its type, matrix and rays following, any other value refused by name.
import test from 'node:test'
import assert from 'node:assert/strict'
import { camera } from './index.ts'
import { Camera } from './camera.ts'

const BOX = { fov: 60, aspect: 1.5, near: 0.5, far: 80, left: -4, right: 4, top: 3, bottom: -3 }

/** `eye`'s writes counted, as a world hears them. */
function posing(eye: Camera) {
  const seen = { posed: 0 }
  eye._link = { pose: () => seen.posed++ } as unknown as Camera['_link']
  return seen
}

test('a projection switched on the camera as it stands: its type, matrix and rays follow it', () => {
  const eye = camera.perspective(BOX)
  const seen = posing(eye)
  const perspective = [...eye.projectionMatrix.elements]
  eye.projection = 'orthographic'
  assert.equal(eye.type, 'OrthographicCamera')
  assert.deepEqual(
    eye.projectionMatrix.elements,
    camera.orthographic(BOX).projectionMatrix.elements,
  )
  const [ray, box] = [eye, camera.orthographic(BOX)].map((one) => one.rayThrough(1, 1, 1.5))
  assert.deepEqual(ray.direction.toArray(), [0, 0, -1], 'straight down the view')
  assert.deepEqual(ray.origin.toArray(), box.origin.toArray(), 'from the box’s corner')
  assert.equal(seen.posed, 1, 'its world draws it again')
  eye.projection = 'perspective'
  assert.deepEqual([...eye.projectionMatrix.elements], perspective)
  assert.equal(eye.type, 'PerspectiveCamera')
  assert.equal(seen.posed, 2)
})

test('a projection written again costs nothing; another value is refused by name, nothing changed', () => {
  const eye = camera.orthographic(BOX)
  const seen = posing(eye)
  const held = [...eye.projectionMatrix.elements]
  eye.projection = 'orthographic'
  assert.throws(() => (eye.projection = 'fisheye' as Camera['projection']), /projection/)
  assert.throws(() => new Camera('fisheye' as Camera['projection']), /projection/)
  assert.deepEqual(
    [eye.projection, eye.type, seen.posed],
    ['orthographic', 'OrthographicCamera', 0],
  )
  assert.deepEqual([...eye.projectionMatrix.elements], held)
})

test('a clone keeps the projection; a copy takes its source’s with its optics', () => {
  const eye = camera.perspective(BOX)
  eye.projection = 'orthographic'
  assert.equal(eye.clone().projection, 'orthographic')
  const other = camera.perspective().copy(eye)
  assert.deepEqual([other.projection, other.type], ['orthographic', 'OrthographicCamera'])
  assert.deepEqual(other.projectionMatrix.elements, eye.projectionMatrix.elements)
})

const OPTICS = [
  'fov',
  'near',
  'far',
  'aspect',
  'zoom',
  'left',
  'right',
  'top',
  'bottom',
  'overscan',
] as const

test('an optic, the fit and the kept shape written with the value held cost nothing', () => {
  const eye = camera.orthographic(BOX)
  const seen = posing(eye)
  const matrix = eye.projectionMatrix
  // Each written back as it reads, as an editor writes a whole lens at each edit.
  for (const optic of OPTICS) eye[optic] = Number(eye[optic])
  eye.fitAspect = true
  eye.constrainAspectRatio = false
  assert.equal(seen.posed, 0, 'nothing drawn again')
  eye.top = 4
  eye.fitAspect = false
  eye.constrainAspectRatio = true
  assert.equal(seen.posed, 3, 'each other value drawn once')
  const other = camera.orthographic({ ...BOX, top: 4, fitAspect: false })
  assert.deepEqual([...matrix.elements], [...other.projectionMatrix.elements])
})
