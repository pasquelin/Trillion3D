// The page of the small lamp proof (`small-lamp.gpu.ts`): a lamp a hand wide over a grey floor, above what the camera sees, the only
// light of the world. Its bounding sphere is smaller than the meshes the fields keep for their size.
import { floorAt, LEVELS } from './emissiveBouncePage.ts'

/** The lamp, 17 cm of bounding radius, over the floor the camera looks at, outside the image. */
const LAMP = {
  size: [0.2, 0.2, 0.2],
  at: [0, 1.6, 2.2],
  eye: [0, 1, 4.5],
  look: [0, 0, 2],
} as const
/** Its emission: a bulb's, so small and so bright. */
const LIT = 300

/** The floor under the lamp at each level: lit, dark, and lit once the world held dark. */
export async function run() {
  const floors: Record<
    string,
    Record<'lit' | 'dark' | 'switched', Awaited<ReturnType<typeof floorAt>>>
  > = {}
  for (const preset of LEVELS)
    floors[preset] = {
      lit: await floorAt(preset, LIT, [], LAMP),
      dark: await floorAt(preset, 0, [], LAMP),
      switched: await floorAt(preset, 0, [{ emission: LIT }], LAMP),
    }
  return { floors }
}
