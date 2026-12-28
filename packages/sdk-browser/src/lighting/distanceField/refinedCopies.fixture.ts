// The copies the tests of a mesh's landed mips stand (`refinedCopies.test.ts`, `landedCopies.test.ts`).
import { elementsOf, rootAt, type Root } from './objectTracker.fixture.ts'

/** A copy at (`x`, `z`) metres, `scale` metres from its centre to each side of its box. */
export function copyAt(x: number, z: number, scale: number): Root {
  const root = rootAt(x)
  const elements = elementsOf(root)
  elements[0] = elements[5] = elements[10] = scale
  elements[14] = z
  return root
}

/** `count` copies in a square `wide` metres wide about the origin. */
export function square(count: number, wide: number, scale: number) {
  const side = Math.ceil(Math.sqrt(count))
  const at = (k: number) => (k / (side - 1) - 0.5) * wide
  return Array.from({ length: count }, (_, k) =>
    copyAt(at(k % side), at(Math.floor(k / side)), scale),
  )
}
