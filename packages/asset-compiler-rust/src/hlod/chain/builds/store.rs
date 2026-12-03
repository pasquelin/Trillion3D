//! The HLOD cells the compile cache keeps: each cell's job under its key (`keys.rs`), among the
//! cache's derived results (`support::derived`, `HLOD_CELL_KIND`), read back instead of built
//! while its key holds — a whole compile of a world is rebuilt as soon as one object moves, its
//! cells are not. A job read back whose cooked images' level files left the texture store is
//! built again (`stored::levels_present`). Each published manifest names the keys its world read
//! (`cellKeys`), and the prune keeps those alone (`compiler/cache/prune.rs`).
use super::keys::Sources;
use super::{stored, Job};
use crate::compiler::cache::storage::native_dir;
use crate::hlod::options::Assigned;
use crate::support::derived::Derived;
use std::path::PathBuf;

/// What the HLOD cells are filed under among the derived results.
pub(crate) const HLOD_CELL_KIND: &str = "hlod-cell";

/// Version of what a cell's job makes, beside the world-roots products' and the compiler's: a
/// change to the jobs no other version tells moves it, and every cell is built again.
pub(crate) const HLOD_CELL_VERSION: u32 = 1;

/// The format a cell's job is made in, the first thing its key names: the cell jobs' own version,
/// the world-roots products' (`WORLD_ROOTS_VERSION`) and the compiler's. The implementation's
/// fingerprint names the folder the derived results lie in.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Format {
    pub version: u32,
    pub roots: u32,
    pub compiler: &'static str,
}

impl Format {
    /// This compiler's.
    pub(crate) const CURRENT: Self = Self {
        version: HLOD_CELL_VERSION,
        roots: super::super::WORLD_ROOTS_VERSION,
        compiler: crate::COMPILER_VERSION,
    };
}

/// The cells of the job's cache: where they are kept, the format and the sources their keys
/// read, and each published node's resolved assignment, which an object's key reads.
pub(crate) struct CellStore<'a> {
    derived: Derived,
    native: PathBuf,
    pub(crate) format: Format,
    pub(crate) sources: Sources,
    pub(crate) assignments: &'a [Assigned],
}

impl<'a> CellStore<'a> {
    /// The cells of the cache at `cache`, keyed in `format` over `sources`.
    pub(crate) fn new(
        cache: &std::path::Path,
        (format, sources): (Format, Sources),
        assignments: &'a [Assigned],
    ) -> Self {
        Self {
            derived: Derived::new(cache),
            native: native_dir(cache),
            format,
            sources,
            assignments,
        }
    }

    /// The job kept under `key`, its actors standing in cell `cell`; none when there is none, it
    /// does not read whole, or a level file of its images is gone.
    pub(super) fn get(&self, key: &str, cell: usize) -> Option<Job> {
        let job = stored::decode(&self.derived.get(HLOD_CELL_KIND, key)?, cell)?;
        let actors = job.made.as_deref().unwrap_or_default();
        let whole =
            (actors.iter()).all(|actor| stored::levels_present(&self.native, actor.images()));
        whole.then_some(job)
    }

    /// Keeps `job` under `key`. A job that cannot be written is only built again next time.
    pub(super) fn put(&self, key: &str, job: &Job) {
        self.derived.put(HLOD_CELL_KIND, key, &stored::encode(job));
    }
}
