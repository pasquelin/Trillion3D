/**
 * The pawn's door to the core: whether a kind of controls is the pawn family's (`pawnKind`), that
 * family's round the controls wait on (`pawnRound`), and the types the controls name of what the
 * player drives — a pawn, its input and what `possess` takes, a controller on a spring arm. What it
 * reaches is in the base download already; the controllers, the spring arm and the controls' part
 * the family makes are the `pawn` family's (`./pawnCode.ts`), fetched by the first world whose
 * controls ask for one while the module runs (`check:module-borders`). The module's life in a world
 * is read through `life/engine.ts`; tests read the rest through the kit (`./kit.fixture.ts`).
 */
export { pawnKind, pawnRound } from './pawnUse.ts'
export type { Pawn, PawnInput, PawnTarget } from './pawn.ts'
export type { ArmControls } from './armControls.ts'
