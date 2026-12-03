// The mixers' rich update — layers, masks, fades, montages, events and root motion
// (`mixerRich.ts`) — as code another family composes: the animation graph's (`graphCode.ts`) and
// the ragdolls' (`physics/ragdoll/ragdollCode.ts`), each installing it as its chunk arrives. The
// core never holds it (`check:module-borders`).
export { installRich } from './mixerRich.ts'
