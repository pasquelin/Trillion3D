// The session's code there before a test makes its worlds, as in a page that opened one before: a
// world's contents are then made with it (`contentsAhead.ts`), no wait of their own.
import { families } from '../host/families.ts'

await families.session.load()
