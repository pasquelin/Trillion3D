# Compiling in a browser

`prepareInBrowser(source, options)` compiles a model in the page: the native compiler built for
WebAssembly, its threads workers, its HLOD baked on the page's GPU. It takes the model's files as
bytes and `prepare`'s options, reports the same events (`onProgress`, each with its `ratio` from 0
to 1), stops on `signal`, and returns `prepare`'s result with the compiled folder, file by file
(`files`), which `world.scene.load(compiled)` loads from memory, no server asked
([a model compiled in the page](create-a-world.md)), and which the page may hand back as `cache` to
the next compilation of the same model: [COMPILER.md](../compiler/in-a-browser.md#in-a-browser).
The compiler reads the model from `files` alone: `resourceBaseUrl`, still required, is only the
prefix the published scene writes before an image the source names by a relative path, never an
address the compile reads — a GLB whose images lie in its buffer reaches none. The page must be
cross-origin isolated. A refusal rejects with an `EngineError` carrying the compiler's code.

`listNodesInBrowser(source, options?)` lists the model's nodes as its compile would publish them,
compiling nothing — any format the compiler reads, converted as a compile converts it —: each
node's `index`, `name`, `parent`, `mesh`, `meshName`, `materials`, `extras` and resolved
`settings`, the scene's `roots`, and the cache folder `files`, a
conversion in it that the next `prepareInBrowser` handed it as `cache` keeps. A rule's `match.index`
names a node by that rank, as `objectSettings: { objects: [{ match: { index }, hlodInclude: false }] }`
keeps one object out of the HLOD without touching the source.
