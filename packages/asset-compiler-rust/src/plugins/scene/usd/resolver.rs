//! The resolver every layer of a USD source is read through: `openusd`'s own, held to the source
//! folder.
//!
//! Composition opens what a layer names — sublayers, references, payloads — wherever it points:
//! an absolute path, a `../` climbing out of the source, a pipe or a device that never ends. A
//! source is not trusted to name only its own files, so a layer is read only when it is an
//! ordinary file under the source folder, followed through its links. Anything else does not
//! resolve: composition leaves it out as it leaves a missing file, and the walk counts it
//! (`layer::unresolved`). A layer inside another package (`a.usdz[b.usda]`) is not a file of the
//! folder either: an archive is extracted before it is read (`usdz.rs`), never inside a layer.
use openusd::ar::{self, Resolver};
use std::{
    borrow::Cow,
    fs, io,
    path::{Path, PathBuf},
    time::SystemTime,
};

/// The default resolver, held to `root`, the canonical source folder.
pub(super) struct Confined {
    inner: ar::DefaultResolver,
    root: PathBuf,
}

impl Confined {
    pub(super) fn new(root: &Path) -> Self {
        Self {
            inner: ar::DefaultResolver::new(),
            root: root.to_path_buf(),
        }
    }
}

/// The file `path` names when it is an ordinary file under `root` once its links are followed;
/// `None` when it climbs out of the root, is missing, or is a folder, a pipe or a device.
pub(super) fn confined(root: &Path, path: &Path) -> Option<PathBuf> {
    let real = crate::support::system::canonical(path).ok()?;
    let ordinary = fs::metadata(&real).ok()?.is_file();
    (ordinary && real.starts_with(root)).then_some(real)
}

impl Resolver for Confined {
    fn create_identifier(&self, asset_path: &str, anchor: Option<&ar::ResolvedPath>) -> String {
        self.inner.create_identifier(asset_path, anchor)
    }
    fn resolve(&self, asset_path: &str) -> Option<ar::ResolvedPath> {
        let resolved = self.inner.resolve(asset_path)?;
        confined(&self.root, &resolved).map(ar::ResolvedPath::new)
    }
    /// The driver reads, it never writes a layer.
    fn resolve_for_new_asset(&self, _asset_path: &str) -> Option<ar::ResolvedPath> {
        None
    }
    fn open_asset(&self, resolved: &ar::ResolvedPath) -> io::Result<Box<dyn ar::Asset>> {
        let file = confined(&self.root, resolved).ok_or_else(|| {
            io::Error::new(
                io::ErrorKind::PermissionDenied,
                format!("{resolved}: not an ordinary file under the source folder"),
            )
        })?;
        Ok(Box::new(fs::File::open(file)?))
    }
    fn identity(&self) -> String {
        format!("{:?}", self.root)
    }
    // What the wrapped resolver answers of a path or an asset, forwarded as the trait asks of a
    // resolver that wraps another: its context-dependent paths, its one spelling of an in-memory
    // layer, its cache, its asset facts.
    fn is_context_dependent_path(&self, asset_path: &str) -> bool {
        self.inner.is_context_dependent_path(asset_path)
    }
    fn in_memory_identifier<'a>(&self, asset_path: &'a str) -> Cow<'a, str> {
        self.inner.in_memory_identifier(asset_path)
    }
    fn cache_id(&self) -> Option<u64> {
        self.inner.cache_id()
    }
    fn get_asset_info(&self, asset_path: &str, resolved: &ar::ResolvedPath) -> ar::AssetInfo {
        self.inner.get_asset_info(asset_path, resolved)
    }
    fn get_modification_timestamp(
        &self,
        asset_path: &str,
        resolved: &ar::ResolvedPath,
    ) -> Option<SystemTime> {
        self.inner.get_modification_timestamp(asset_path, resolved)
    }
}
