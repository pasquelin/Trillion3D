// The pre-exposure of what a mirrored view's surfaces reflect (`environmentWgsl.ts`): the probes' words are divided by it, the reflection
// target is written under it (#1679). Mutants, each red: the irradiance or the rough light read as stored, the target written as summed.
import test from 'node:test'
import { near, reflected } from './environment.fixture.ts'

test('the words are read and the target written under the image’s pre-exposure, as the lighting divides the one and the probes wrote the other', () => {
  for (const surface of [
    { gathered: Math.PI },
    { gathered: 0.3 * Math.PI },
    { gathered: 0.1, coated: true },
    { captured: [0.2, 0.1, 0, 0.5], gathered: 0.1 },
  ]) {
    const [r, g, b, a] = reflected(surface)
    // Under the most a ray is held to (`MAX_RAY`), past which the sky the probes met is cut too.
    for (const preExposure of [1 / 64, 4])
      near(
        reflected({ ...surface, preExposure }).map((c, i) => (i < 3 ? c / preExposure : c)),
        [r!, g!, b!, a!],
        `under ${preExposure}`,
      )
  }
})
