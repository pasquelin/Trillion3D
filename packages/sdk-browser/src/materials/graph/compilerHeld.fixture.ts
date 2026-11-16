// The material graph's compiler held for the tests that compile a graph with no session: the code of
// the `materialGraph` family (`../../session/host/families.ts`), which a session fetches as it reads
// its first graph and which every pass reads through one door (`graphCompiler.ts`, `compileHeld`),
// loaded once before anything compiles. Without it a graph compiled with no session has no program
// (`compilerAbsent`). Every test and fixture that compiles a graph so imports it first.
import { families } from '../../session/host/families.ts'

await families.materialGraph.load()
