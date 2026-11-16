// The wavefront contact shadow's kernel (`bendWgsl.ts`) under thin upright casters, its functions run as shipped (`bendKernel.fixture`):
// a rod standing on a floor, drawn one, two and three pixels wide (a caster half a pixel wide draws as one pixel or none), shadows at
// every phase of the lines exactly the receivers whose ray passes behind it within twice the thickness at a pixel it covers — the depth
// image's own answer: no comb along the shadow's edges (the rod's depth never mixed with the floor's beside it), no dot up the rod's
// own side (a ray never starts behind its pixel's face), a wedge leaving the foot, never the block of the rays that passed behind the
// rod farther than the thickness where it stands within 2 % of the floor behind it (no step onto it taken for one surface); and the
// steps about the ends of the entries a workgroup holds are judged as any other.
//
//   node --test packages/sdk-browser/src/lighting/contactShadow/bendThin.test.ts
//
// Mutants (not run), each red here, in packages/sdk-browser/src/lighting/contactShadow/bendWgsl.ts:
//   one surface across by the 2 % edge (the comb, the dots):
//     sed -E -i '' 's/let plane=abs\(lower\+upper-2\.0\*near\)<=\$\{wgslF32\(PLANE_SLACK\)\}\*abs\(upper-lower\);/let plane=abs(select(lower,upper,off>0.0)-near)<=abs(near)*0.02;/' <file>
//   piercing by the 2 % edge along (the block and its ear):
//     sed -E -i '' 's/return rise>=min\(before,after\)-slack&&rise<=max\(before,after\)\+slack;/return abs(rise)<=abs(z1)*0.02;/' <file>
//   piercing at every step: sed -E -i '' 's/return rise>=min\(before,after\)-slack&&rise<=max\(before,after\)\+slack;/return true;/' <file>
//   no entry before the line: sed -E -i '' 's/if\(e<0\)\{return bendEnds\[0\];\}/if(e<0){return 0.0;}/' <file>
//   no entry after those held: sed -E -i '' 's/if\(e==ahead\)\{return bendEnds\[1\];\}//' <file>
import test from 'node:test'
import assert from 'node:assert/strict'
import { ALONG, G, PHASES, THICKNESS, type Vec, kernel, meets, span } from './bendKernel.fixture.ts'

/** The rod's foot row: the floor at rows below it is nearer than the rod, at rows above farther, by 0.28 % of its ray constant a row
 *  (a floor seen at a grazing angle at half the display's side), so for the ten rows above the foot the rod stands within 2 % of it. */
const FOOT = 20
const FLOOR_FALL = 0.0028
/** The rod's first column, and its depth: the floor's at its foot, the same up its whole column (its face toward the eye). */
const COLUMN = 80
const ROD = (ALONG + FOOT) * G
type Pixels<T> = (x: number, y: number) => T
/** The pixels a rod `width` pixels wide covers, by column and row. */
const rodOf =
  (width: number): Pixels<boolean> =>
  (x, y) =>
    y >= FOOT && x >= COLUMN && x < COLUMN + width
/** The depth image of the floor and the rod `rod`. */
const sceneOf =
  (rod: Pixels<boolean>): Pixels<number> =>
  (x, y) =>
    rod(x, y) ? ROD : (ALONG + y) * G * (1 - FLOOR_FALL * (y - FOOT))
/** The lines tried climb 0.8 of a column a row toward the rod (y their major axis), starting two columns apart. */
const STRIDE = [0.8, 1]
const LINES = 21
const LANES = span(0, 63)
/** What `pixels` holds under entry `j` of the line from `start`. */
const under = <T>(pixels: Pixels<T>, start: Vec, j: number) =>
  pixels(Math.floor(start[0]! + STRIDE[0]! * j), Math.floor(start[1]! + j))

/** The depth image's own answer for the ray of `lane` of the line from `start`: the first step at which the pixel under the line is
 *  in front of the ray by less than twice the thickness (of its depth), within 64 steps; 0 for none. */
function truth(depth: Pixels<number>, start: Vec, lane: number) {
  const ray = under(depth, start, lane) / (ALONG + lane)
  for (let s = 1; s <= 64; s++) {
    const z = under(depth, start, lane + s)
    const along = ALONG + lane + s
    if ((z * (1 - 2 * THICKNESS)) / along <= ray && ray < z / along) return s
  }
  return 0
}

/** Whether the ray of `lane` passes behind the rod farther than twice the thickness where it first comes onto it, at a step from a
 *  floor within 2 % of the rod: a ray the rule that joined two depths within 2 % into one surface took for one that went through it. */
function behindNearFloor(rod: Pixels<boolean>, depth: Pixels<number>, start: Vec, lane: number) {
  const ray = under(depth, start, lane) / (ALONG + lane)
  for (let j = lane + 1; j <= lane + 64; j++) {
    if (!under(rod, start, j) || under(rod, start, j - 1)) continue
    const floor = under(depth, start, j - 1)
    return ray < (ROD * (1 - 2 * THICKNESS)) / (ALONG + j) && ROD - floor <= 0.02 * floor
  }
  return false
}

test('a rod one, two or three pixels wide shadows exactly the receivers whose ray passes behind it within the thickness', () => {
  for (const width of [1, 2, 3]) {
    const rod = rodOf(width)
    const depth = sceneOf(rod)
    const k = kernel(depth)
    let shadowed = 0
    let onRod = 0
    let behind = 0
    for (let line = 0; line < LINES; line++) {
      for (const phase of PHASES) {
        const start = [COLUMN - 59.5 + 2 * line + phase, 0.5]
        const steps = meets(k, start, STRIDE, false, LANES)
        const where = `${width} px, line ${line}, phase ${phase}`
        assert.deepEqual(
          steps,
          LANES.map((lane) => truth(depth, start, lane)),
          where,
        )
        for (const lane of LANES) {
          if (steps[lane]! > 0) shadowed++
          if (under(rod, start, lane)) onRod++
          if (behindNearFloor(rod, depth, start, lane)) behind++
        }
      }
    }
    // The scene holds what each rule is about: a shadow, receivers on the rod's own pixels (lit, each), and rays that pass behind the
    // rod near its foot farther than the thickness (lit, each: the block's and its ear's).
    assert.ok(
      shadowed > 0 && onRod > 0 && behind > 0,
      `${width} px: ${shadowed}, ${onRod}, ${behind}`,
    )
  }
})

test('the steps about the ends of the entries held are judged as any other', () => {
  // A ground, then a ramp rising 2.4 % of its constant a column from x = 0.5: the crease lies between the line's first two entries,
  // and the ray of lane 0, on the ground, goes into the ramp behind it by 1.2 % at its first step — through it, as the step before the
  // line's first entry (the entry before the line) and the step after tell.
  const first = (x: number) => (ALONG + x) * G * (x < 1 ? 1 - 1e-4 * x : 1 + 0.024 * (x - 0.5))
  assert.deepEqual(meets(kernel(first), [0.5, 20.5], [1, 0], true, [0]), [1])
  // A crease between the last two entries held, a ramp rising 4 % a column: the ray of lane 63 goes into it at its 64th step, behind
  // it by 1.4 % — through it, as the step after the last entry held (the entry after them) tells.
  const last = (x: number) => (ALONG + x) * G * (1 - 1e-4 * x + (x < 127 ? 0 : 0.04 * (x - 126.5)))
  assert.deepEqual(meets(kernel(last), [0.5, 20.5], [1, 0], true, [63]), [64])
})
