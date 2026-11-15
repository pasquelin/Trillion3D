// After a commit, the files its pre-commit's gates staged again — its format — take in the real
// index the blobs the commit holds where that index still holds the ones from before
// (`followRestaged`): a commit by path leaves no file staged older than itself. Then the local
// post-commit hook runs.
import { followRestaged, runLocalHook } from './lib.ts'

followRestaged()
runLocalHook('post-commit', process.argv.slice(2))
