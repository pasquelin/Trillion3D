/** The browser compiler's public face, which the browser's public index publishes: the model
 *  compiler run in the page — `prepareInBrowser`, `listNodesInBrowser`, the memory a run takes by
 *  default — and the types of its sources, options and answer (`docs/compiler/in-a-browser.md`).
 *  The two calls name no world: they fetch the compiler's family whatever a world's `compiler`
 *  module says. */
export { BROWSER_RAM_BUDGET_MB, listNodesInBrowser, prepareInBrowser } from './browserCompile.ts'
export type {
  BrowserCompilation,
  BrowserListOptions,
  BrowserPrepareOptions,
  BrowserSource,
} from './browserCompile.ts'
