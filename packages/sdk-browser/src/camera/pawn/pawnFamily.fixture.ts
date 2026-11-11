// The pawn family loaded ahead of the tests that make a character or a pawn: `world.controls`
// makes them at once, as a page does once the family has come.
import { families } from '../../session/host/families.ts'

await families.pawn.load()
