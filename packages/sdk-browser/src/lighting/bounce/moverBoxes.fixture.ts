// The movers' list as the screen probes' kernels bind it (`../movers/moverListWgsl.ts` `MoverList`), built in JavaScript for the tests of the
// mover's level: a box each, the eye at the world's origin and the probes' frame the world's.
import { f32Bits } from '../../../../math/src/float/bits.ts'
import { moverListOf } from '../movers/moverList.fixture.ts'

/** The blue column of the colour-bounce room, a world box, its sizes binary-exact: 0.75 wide, 1.5 tall, 0.625 deep, its low z face 1.75 m behind the eye's plane. */
export const COLUMN = { low: [-0.375, 0, -1.75], high: [0.375, 1.5, -1.125] }

/** The greatest finite float's bits: the record's nearest mover where no box is near (`SP_LEVEL_FAR`). */
export const FAR = 0x7f7fffff

/** The float of 32 bits. */
export const f32Of = (word: number) => new Float32Array(new Uint32Array([word]).buffer)[0]!

/** The list's uniform over `boxes`, box `c` the cluster `c`, as still as they are: each box before its box now. */
export const clusters = (boxes: readonly (typeof COLUMN)[]) => moverListOf(boxes)

/** The parameters' words of an eye at the world's origin (`sp.eyeXY`, `sp.eyeZ`). */
export const moverBits = { eyeXY: [0, 0, 0, 0], eyeZ: [0, 0, 0, 0] }

/** A hit word at `distance`, a still one (`spHitWord`). */
export const hitWord = (distance: number) => (f32Bits(distance) & 0x7ffffffe) >>> 0
