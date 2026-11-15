// Generic hook: only hands over to the tool-installed hook of the same name, given first.
// `.githooks/post-checkout` is a symbolic link to its shim.
import { runLocalHook } from './lib.ts'

const [name = '', ...args] = process.argv.slice(2)
runLocalHook(name, args)
