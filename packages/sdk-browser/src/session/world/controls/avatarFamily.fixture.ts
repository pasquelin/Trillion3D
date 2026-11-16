// The avatar family loaded ahead of the tests that make a character or an avatar: `world.controls`
// makes them at once, as a page does once the family has come.
import { families } from '../../host/families.ts'

await families.avatar.load()
