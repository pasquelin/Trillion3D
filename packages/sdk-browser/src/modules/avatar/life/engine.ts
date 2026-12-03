/**
 * The avatar's life door to the world's parts: the module's life in a world (`createAvatarLife`), which
 * its manager starts and stops (`session/world/worldModules.ts`), and its word on the world's
 * controls (`avatarSwitch`), which the controls make and the life is bound to. It reaches none of the
 * family's code: the controllers are made through the controls' own reading of the family.
 */
export { createAvatarLife, avatarSwitch, type AvatarSwitch } from './life.ts'
