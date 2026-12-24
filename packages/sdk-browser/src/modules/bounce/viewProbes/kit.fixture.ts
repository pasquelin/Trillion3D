// The view probes' kit, for a bench that reads their integration alone: its program
// (`integrateShader`) and its binding of the tiles' kept ranks (`headerBinding`), with no more of
// the bounce's code than they hold — apart from the bounce's kit (`../kit.fixture.ts`), which loads
// the family's whole code.
export { integrateShader } from './integratePassWgsl.ts'
export { headerBinding } from './resources.ts'
