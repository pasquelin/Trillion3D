// A module's declaration as the tests of every module read it, in the package that declares them.
import type { ModuleDescriptor } from './descriptor.ts'

/** A module's declaration as its tests read it: its name, whether it runs by default, the modules
 *  it requires and its parts. */
export const declared = ({ name, enabledByDefault, requires, parts }: ModuleDescriptor) => [
  name,
  enabledByDefault,
  requires,
  parts,
]
