import { translation, translationList } from '../../../../math/src/matrix/matrix4.fixture.ts'

/** A world moved `x` along x, its sixteen numbers column by column. */
export { translationList as alongX }

/** A root whose world is moved `x` along x, in doubles. */
export const rootAt = (x: number) => ({ world: { elements: translation(x) } })
