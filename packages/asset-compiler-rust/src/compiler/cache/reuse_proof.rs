//! Proof that a cached folder is whole before `reuse.rs` keeps it: every product of the
//! folder against the fingerprint the manifest recorded, every cell against the record its tables'
//! pages hold, every page and sidecar of the manifest against its slot, every object it names against its
//! content-addressed name, every baked texture level it names by its presence. A folder whose HLOD
//! left out a material graph its device did not compile is never kept (`check_graphs`).
use super::reuse::{Check, Reused};
use crate::compiler::pages::manifest::read_manifest;
use crate::*;

mod textures;
pub(crate) use textures::check_textures;

/// The folder under `key`, checked head to objects. The first failed check names
/// the reason and stops the proof: the job then recompiles.
pub(crate) fn prove(
    o: &Options,
    key: &str,
    directory: &Path,
    head: &[u8],
    pool: &rayon::ThreadPool,
) -> Check<Reused> {
    let root: Value = serde_json::from_slice(head).map_err(|e| format!("manifest: {e}"))?;
    // The root first: a folder of another job or format is refused before a page is read.
    let format = check_head(&root, key, &o.scope)?;
    // The objects are named by the manifest's head by the rule prune keeps them by
    // (`object_descriptors`), the chains by the sidecar columns (`baked_chains`), each sidecar proven as its page is read, and read once: the digests and
    // levels proven are what prune keeps.
    let paged = read_manifest(directory, &root)?;
    check_graphs(&paged.manifest)?;
    let levels = super::prune::baked_chains(&paged).map_err(|e| e.message)?;
    let manifest = paged.manifest;
    let mut objects = BTreeMap::new();
    for descriptor in super::prune::object_descriptors(&manifest) {
        // A digest forms a path, and the proof removes an object that does not hash to it.
        let sha256 = (descriptor["sha256"].as_str())
            .filter(|sha256| crate::manifest_binary::is_digest(sha256))
            .ok_or("an object is not named by a digest")?;
        let bytes = objects.entry(sha256.to_string()).or_insert(None);
        *bytes = bytes.or(descriptor["bytes"].as_u64());
    }
    let record = manifest[super::publish::FILES_FIELD].as_object().cloned();
    let mut files = crate::compiler::tables::cell_records(directory)?; // The manifest's records win.
    files.extend(record.ok_or("manifest records no files")?);
    let mut items = record_items(directory, &files)?;
    let files = items.len();
    items.extend(objects.iter().map(|(digest, &bytes)| Item {
        path: object_path(o, digest),
        sha256: digest.clone(),
        bytes,
        what: format!("object {digest}"),
    }));
    let sizes = prove_all(o, pool, &items)?;
    let (file_bytes, object_bytes) = sizes.split_at(files);
    let texture_levels = check_textures(&native_dir(&o.cache), &manifest, &levels)?;
    let textures = levels.into_iter().map(|level| level.sha256).collect();
    Ok(Reused {
        report: json!({"files":files,"fileBytes":file_bytes.iter().sum::<u64>(),"objects":objects.len(),"objectBytes":object_bytes.iter().sum::<u64>(),"textureLevels":texture_levels}),
        keep: Keep {
            objects: objects.into_keys().collect(),
            textures,
            cells: super::prune::cell_keys(&manifest),
        },
        manifest,
        format,
    })
}

/// The head of the manifest says whose product it is: this key, this scope, this
/// compiler, a format this compiler writes — returned, for the pointer. Anything
/// else under the key is a folder written by hand or by another build, never reused.
fn check_head(manifest: &Value, key: &str, scope: &str) -> Check<u32> {
    let expected = [
        ("status", json!("ready")),
        ("key", json!(key)),
        ("scope", json!(scope)),
        ("compilerVersion", json!(COMPILER_VERSION)),
    ];
    if let Some((field, _)) = expected
        .iter()
        .find(|(field, value)| manifest[*field] != *value)
    {
        return Err(format!("manifest {field} is not this job's"));
    }
    let format = manifest["formatVersion"].as_u64().unwrap_or(0) as u32;
    if ![FORMAT_VERSION, CLUSTERED_BLEND_FORMAT_VERSION].contains(&format) {
        return Err(format!(
            "manifest format {format} is not one this compiler writes"
        ));
    }
    Ok(format)
}

/// Refuses a folder whose HLOD left out a material graph its device did not compile
/// (`hlod::chain::graphs::GRAPHS_LEFT_OUT`): the product is that device's, not the job's — a run
/// on a device compiling the graph bakes it —, so it is built again, as Unreal saves a material's
/// shader map to its derived data cache only once it compiled (`ShaderCompiler.cpp`).
fn check_graphs(manifest: &Value) -> Check<()> {
    let left_out = &manifest["worldRoots"][crate::hlod::chain::graphs::GRAPHS_LEFT_OUT];
    match left_out.as_array().is_some_and(|names| !names.is_empty()) {
        true => Err(format!(
            "its HLOD left out the graphs of {left_out}, which its device did not compile"
        )),
        false => Ok(()),
    }
}

/// One file to prove: where it is, what it must hash to, its recorded size when
/// the record has one, and how the reason names it.
struct Item {
    path: PathBuf,
    sha256: String,
    bytes: Option<u64>,
    what: String,
}

/// Every product recorded, by name, fingerprint and size. A missing record is
/// a folder written before records existed, or by hand: not proven. A name is
/// checked before it forms a path.
fn record_items(directory: &Path, files: &serde_json::Map<String, Value>) -> Check<Vec<Item>> {
    files
        .iter()
        .map(|(name, expected)| {
            if !is_safe_source_name(name) {
                return Err(format!("file record names {name:?}"));
            }
            let (Some(sha256), Some(bytes)) =
                (expected["sha256"].as_str(), expected["bytes"].as_u64())
            else {
                return Err(format!("file record of {name} has no fingerprint or size"));
            };
            Ok(Item {
                path: directory.join(name),
                sha256: sha256.to_string(),
                bytes: Some(bytes),
                what: name.clone(),
            })
        })
        .collect()
}

/// One file against its size, when recorded, then its fingerprint: a file of
/// another size is refused on its metadata, never read; one that does not hash to
/// its fingerprint is removed. Returns the size read.
fn proven(o: &Options, item: &Item) -> Check<u64> {
    check(o).map_err(|e| e.message)?;
    let Item {
        path,
        sha256,
        bytes,
        what,
    } = item;
    if let Some(expected) = *bytes {
        let size = fs::metadata(path)
            .map_err(|e| format!("{what}: {e}"))?
            .len();
        if size != expected {
            return Err(format!(
                "{what} is {size} bytes, not what the manifest recorded"
            ));
        }
    }
    let (found, size) = hash_file_sized(path).map_err(|e| format!("{what}: {e}"))?;
    if found != *sha256 {
        // The store trusts an object by its name and length: one that rotted in place goes, so the
        // compile that follows writes it again instead of keeping it.
        let _ = fs::remove_file(path);
        return Err(format!("{what} does not match its fingerprint"));
    }
    Ok(size)
}

/// Every item side by side on the job's pool, once for files and objects alike:
/// hashed whole, where the compile path trusts an object by its name and length
/// (`storage.rs`, `store_digest`). Returns the sizes, in item order.
fn prove_all(o: &Options, pool: &rayon::ThreadPool, items: &[Item]) -> Check<Vec<u64>> {
    pool.install(|| {
        items
            .par_iter()
            .map(|item| proven(o, item))
            .collect::<Check<_>>()
    })
}
