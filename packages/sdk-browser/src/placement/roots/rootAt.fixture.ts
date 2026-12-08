import { translation } from '../../../../math/src/matrix/matrix4.fixture.ts'

/** A root whose world is moved `x` along x, in doubles. */
export const rootAt = (x: number) => ({ world: { elements: translation(x) } })
