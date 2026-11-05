# Compiling in a browser

`prepareInBrowser(source, options)` compiles a model in the page: the native compiler built for
WebAssembly, its threads workers, its HLOD baked on the page's GPU. It takes the model's files as
bytes and `prepare`'s options, reports the same events (`onProgress`, each with its `ratio` from 0
to 1), stops on `signal`, and returns `prepare`'s result with the compiled folder, file by file
(`files`), which the page serves as any compiled model's and may hand back as `cache` to the next
compilation of the same model: [COMPILER.md](../compiler/in-a-browser.md#in-a-browser). The page
must be cross-origin isolated. A refusal rejects with an `EngineError` carrying the compiler's code.
