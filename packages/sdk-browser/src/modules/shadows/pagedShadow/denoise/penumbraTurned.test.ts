// The penumbra a sun's disk spreads its shadow by (`penumbraWgsl.ts`) as the light, or the surface, turns by a little: no step.
import test from 'node:test'
import assert from 'node:assert/strict'
import { unit, type Vec3 } from '../../../../../../math/src/vector/vectorTuple.ts'
import { SIZE, type Sun, penumbraOf, planePoint } from './penumbra.fixture.ts'

// The taps follow the ellipse of the disk in the screen, whose axes turn at once where it is nearly a circle, and whose moves
// carry a tap from a pixel to the next: neither may show, the shadow flickering as the light or the eye turns.
test('a light or a surface turned by a twentieth of a degree moves no share by more than two 255ths', () => {
  const pixel = 20 / SIZE
  const edge = (x: number, y: number) =>
    Math.max(0, Math.min(1, ((x - 16) * 0.88 + (y - 16) * 0.48) / 1.5 + 0.5))
  const distance = (x: number, y: number) => (edge(x, y) < 1 ? (4 * pixel) / 0.1 : -1)
  const worst = { step: 0, at: '' }
  const FACING: Vec3 = [0, 0, 1]
  for (const [normal, light] of [
    [FACING, FACING],
    [FACING, unit([0.5, 0.5, 1])],
    [unit([0.2, 0.2, 1]), unit([0.2, 0.2, 1])],
    [unit([0, 1, 0.4]), unit([0, 1, 0.4])],
  ] as const)
    for (const turned of ['light', 'surface'])
      for (const toward of [0, 0.8, 1.6, 2.4]) {
        let last: number[] | undefined
        for (let step = -10; step <= 10; step++) {
          const turn = (v: Vec3): Vec3 =>
            unit([
              v[0] + step * 0.0009 * Math.cos(toward),
              v[1] + step * 0.0009 * Math.sin(toward),
              v[2],
            ])
          const n = turned === 'surface' ? turn(normal) : normal
          const wall = (x: number, y: number) => -planePoint(n, x, y)[2]
          const suns: Sun[] = [[...(turned === 'light' ? turn(light) : light), 0.1]]
          const now = penumbraOf({ share: edge, distance, wall, normal: n, suns }).row(14, 18)
          now.forEach((v, i) => {
            const moved = 255 * Math.abs(v - (last?.[i] ?? v))
            if (moved > worst.step)
              Object.assign(worst, { step: moved, at: `${normal} ${light} ${turned} ${toward}` })
          })
          last = now
        }
      }
  assert.ok(worst.step < 2, `${worst.step} at ${worst.at}`)
})
