/** A world moved `x` along x, its sixteen numbers column by column. */
export const alongX = (x: number) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1]

/** A root whose world is moved `x` along x (`alongX`), in doubles. */
export const rootAt = (x: number) => ({ world: { elements: Float64Array.from(alongX(x)) } })
