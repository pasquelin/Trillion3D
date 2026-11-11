// The page install family (`families.pageInstall`), fetched with the page cache and awaited before
// its first page is staged (`installer.ts`): the transcode and link passes, made from their programs
// (`transcodeWgsl.ts`), and the batches that run them.
export { installStages } from './installPasses.ts'
export { createPageInstaller } from './installBatch.ts'
