import test from 'node:test'
import assert from 'node:assert/strict'
// A cine camera as Unreal's `UCineCameraComponent`: its field of view the film's height through the
// lens (`GetVerticalFieldOfViewInternal`, the crop taken), its current values held to the lens'
// limits (`RecalcDerivedData`), and its depth of field pass handed the lens (`UpdateCameraLens`).
// References from Unreal's formulas: 2·atan(height / 2f), in degrees.
import { CineCamera } from './cineCamera.ts'
import { effect } from '../../effect/index.ts'
import { createSequence } from '../../sequence/sequenceTracks.ts'
import { Object3D } from '../../object/object3d.ts'

const near = (actual: number, expected: number, what: string) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${what}: ${actual} ≠ ${expected}`)

test('the field of view is the film height through the lens, cropped where the crop is wider', () => {
  const lens = new CineCamera()
  assert.deepEqual([lens.focalLength, lens.sensorWidth, lens.sensorHeight], [35, 23.76, 13.365])
  near(lens.fov, 21.618615677829656, 'Unreal default lens on its 16:9 film')
  lens.focalLength = 50
  lens.cropAspectRatio = 2.39
  near(lens.croppedSensorHeight, 9.94142259414226, 'cropped to 2.39')
  near(lens.fov, 11.354722266710645, 'a 50 mm lens on the cropped film')
  lens.cropAspectRatio = 0
  lens.fov = 40
  near(lens.focalLength, 18.360017855505514, 'a field of view sets the focal length that gives it')
  near(
    lens.projectionMatrix.elements[5],
    1 / Math.tan((20 * Math.PI) / 180),
    'the projection follows',
  )
})

test('the current values stay within the lens: focal length, aperture, nearest focus', () => {
  const lens = new CineCamera({ minFocalLength: 24, maxFocalLength: 70, minFStop: 2, maxFStop: 16 })
  lens.focalLength = 200
  assert.equal(lens.focalLength, 70)
  lens.aperture = 1.4
  assert.equal(lens.aperture, 2)
  lens.focusDistance = 0.001
  assert.equal(lens.focusDistance, 0.015, 'never nearer than the 15 mm it focuses')
  lens.maxFocalLength = 10
  assert.equal(lens.maxFocalLength, 24, 'a longest under the shortest is raised to it')
  assert.throws(() => (lens.bladeCount = 3.5), TypeError)
  assert.throws(() => (lens.sensorWidth = 0), TypeError)
  assert.throws(() => new CineCamera({ focusMethod: 'tracking' as never }), TypeError)
})

test('the depth of field pass takes the lens; disable turns it off; doNotOverride leaves it', () => {
  const pass = effect.depthOfField({ aperture: 8, focusDistance: 3 })
  const lens = new CineCamera({ aperture: 2.8, focusDistance: 5, depthOfField: pass })
  assert.deepEqual(
    [pass.aperture, pass.focusDistance, pass.minAperture, pass.bladeCount, pass.sensorWidth],
    [2.8, 5, 1.2, 7, 23.76],
  )
  lens.focusDistance = 2.5
  assert.equal(pass.focusDistance, 2.5, 'a focus pull reaches the pass')
  lens.focusMethod = 'disable'
  assert.equal(pass.focusDistance, 0)
  lens.focusMethod = 'doNotOverride'
  pass.aperture = 11
  lens.aperture = 4
  assert.equal(pass.aperture, 11)
})

test('a sequence animates the lens like any property; a clone keeps it', () => {
  const pass = effect.depthOfField()
  const lens = new CineCamera({ depthOfField: pass })
  const sequence = createSequence(new Object3D(), {
    end: 2,
    tracks: [
      {
        kind: 'number',
        target: lens,
        property: 'focusDistance',
        channel: {
          keys: [
            { time: 0, value: 1, interpolation: 'linear' },
            { time: 2, value: 9, interpolation: 'linear' },
          ],
        },
      },
    ],
  })
  sequence.seek(1)
  assert.equal(lens.focusDistance, 5)
  assert.equal(pass.focusDistance, 5)
  const copy = lens.clone()
  assert.ok(copy instanceof CineCamera)
  assert.equal(copy.focusDistance, 5)
  assert.equal(copy.depthOfField, pass)
  near(copy.fov, lens.fov, 'the same lens')
})

test('the picture keeps the film’s shape by default, the crop’s where it names one', () => {
  const lens = new CineCamera()
  assert.equal(lens.constrainAspectRatio, true, 'Unreal’s cine camera constrains its aspect ratio')
  near(lens.aspect, 23.76 / 13.365, 'its 16:9 film')
  lens.squeezeFactor = 2
  near(lens.aspect, (2 * 23.76) / 13.365, 'an anamorphic lens: desqueezed')
  lens.cropAspectRatio = 2.39
  near(lens.aspect, 2.39, 'the crop')
  const { elements } = lens.projectionMatrix
  near(elements[0], elements[5] / 2.39, 'the matrix too')
  assert.equal(new CineCamera({ constrainAspectRatio: false }).constrainAspectRatio, false)
  const copy = lens.clone()
  assert.equal(copy.constrainAspectRatio, true)
  near(copy.aspect, 2.39, 'a clone keeps the shape')
})
