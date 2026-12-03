/** The root of this checkout, or of the installed package, seen from the module of this folder at
 *  `url`, where the source (`packages/sdk-node/src/compiler/`) and its build
 *  (`dist/sdk-node/src/compiler/`) lie at the same depth. */
export const repositoryRoot = (url: string) => new URL('../../../../', url)
