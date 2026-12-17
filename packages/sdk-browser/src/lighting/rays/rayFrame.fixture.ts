// A ray made ready for the shader's triangle test (`triangleRay`, its shipped WGSL run as
// JavaScript), for the tests that call a walk's triangle loop by hand.
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { triangleRay } from '../../../../math/src/wgsl/geometry.ts'

const run = shaderRun<{ triangleRay(origin: number[], direction: number[]): unknown }>(
  wgslModule(triangleRay),
  ['triangleRay'],
  {},
)

/** The ray from `origin` along `direction`, as `triangleRay` makes it ready. */
export const madeReady = (origin: number[], direction: number[]) =>
  run.triangleRay(origin, direction)
