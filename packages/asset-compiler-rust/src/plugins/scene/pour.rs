//! A model a scene places, imported by the driver of its format and poured into the scene.
//!
//! A scene driver that places models (Unity's, the world's) reads no mesh: it asks the registry
//! which driver recognises the model's file, has it produce its intermediate scene, then pours
//! that into its own, its tables' ranks shifted (`tables`, `retarget`). A model is imported once,
//! whatever the number of placements that cite it; a model that would be a scene of the placing
//! driver itself is refused: a driver does not call itself.
use super::convert::{tables::media::relative_under, SceneTables};
use super::*;
use crate::hash_file;
use std::fs;

mod retarget;
mod tables;

use retarget::{retarget, Rule};
pub(crate) use tables::{array, index};

/// A poured model: its glTF as its driver yielded it, the scene rank of each of its meshes, the
/// unit its file declares, in metres (its geometry is already in metres: a record), and whether
/// its images lie under the scene's served root (an archive's extracted ones do not).
pub(crate) struct Poured {
    pub(crate) gltf: Value,
    pub(crate) meshes: Vec<usize>,
    pub(crate) unit: f64,
    pub(crate) served: bool,
}

/// Why a model was not poured: the suffix of its code (`format-unknown`, `nested-scene`,
/// `import-failed`, `buffer-unreadable`) and a note naming it, the placing driver saying it
/// under its own prefix.
pub(crate) struct Unpoured {
    pub(crate) code: &'static str,
    pub(crate) note: Option<String>,
}

impl Unpoured {
    fn new(code: &'static str, note: Option<String>) -> Self {
        Self { code, note }
    }
}

/// Imports `asset` by its own driver and pours it into `scene`; `placing` names the driver that
/// places it, refused as the model's own, and `source_dir` the root the scene's images are
/// served from.
pub(crate) fn pour(
    asset: &Path,
    request: &SceneRequest<'_>,
    scene: &mut SceneTables,
    source_dir: &Path,
    placing: &str,
) -> std::result::Result<Poured, Unpoured> {
    let name = (asset.file_name().unwrap_or_default().to_string_lossy()).to_string();
    let Ok(Routed::Driver(plugin, inputs)) = route(asset) else {
        return Err(Unpoured::new(
            "format-unknown",
            Some(format!("model not read: {name}")),
        ));
    };
    if plugin.name() == placing {
        return Err(Unpoured::new("nested-scene", None));
    }
    let nested = request.nested(asset, &inputs);
    let prepared = plugin.prepare(&nested).map_err(|error| {
        let note = format!("{name}: {} {}", error.code, error.message);
        Unpoured::new("import-failed", Some(note))
    })?;
    let images = prepared.images(asset);
    let unread = || Unpoured::new("buffer-unreadable", None);
    let parent = || asset.parent().map(Path::to_path_buf).ok_or_else(unread);
    let (directory, file, key) = match &prepared {
        PreparedScene::Converted { directory, .. } => (
            directory.clone(),
            "model.gltf".to_string(),
            (directory.file_name().unwrap_or_default().to_string_lossy()).to_string(),
        ),
        PreparedScene::InPlace(file) => (
            parent()?,
            file.clone(),
            hash_file(asset).map_err(|_| unread())?,
        ),
        PreparedScene::Extracted { directory, file } => (
            directory.clone(),
            file.clone(),
            hash_file(asset).map_err(|_| unread())?,
        ),
        PreparedScene::Manifest => return Err(unread()),
    };
    // The manifest the model's driver wrote carries the file unit and its report. A model read
    // in place writes none: its directory is the source's, not a conversion.
    let manifest = match prepared {
        PreparedScene::Converted { .. } => read_manifest(&directory),
        _ => None,
    };
    let unit = manifest.as_ref().map_or(1.0, unit_meters);
    if let Some(manifest) = &manifest {
        // What the model's driver could not yield also belongs to the scene that cites it: its
        // codes come up under their own name — two models missing the same thing add up — and
        // its notes take the model's name, otherwise one would not know which they speak of.
        let counts = manifest["unsupported"].as_object().into_iter().flatten();
        let notes = manifest["notes"].as_array().into_iter().flatten();
        scene.report.merge(
            counts.filter_map(|(code, count)| Some((code.as_str(), count.as_u64()? as usize))),
            notes.filter_map(|note| Some(format!("{name}: {}", note.as_str()?))),
        );
    }
    let (gltf, binary) =
        crate::compiler::source::flat_document(&directory.join(&file)).map_err(|_| unread())?;
    // The model's images are named relative to its own directory; the scene serves them from
    // the root given to the compiler, so they must be prefixed with that path.
    let relative = relative_under(source_dir, &images);
    let served = relative.is_some();
    let prefix = relative
        .map(|relative| crate::support::uri::encode_relative(Path::new(&relative)))
        .unwrap_or_default();
    let meshes = tables::merge(&gltf, binary.bytes(), &prefix, scene);
    scene.read_model(&name, plugin.name(), &key);
    scene.count("models", 1);
    Ok(Poured {
        gltf,
        meshes,
        unit,
        served,
    })
}

/// Manifest a scene driver wrote beside its conversion.
fn read_manifest(directory: &Path) -> Option<Value> {
    let bytes = fs::read(directory.join(crate::MANIFEST_POINTER)).ok()?;
    serde_json::from_slice(&bytes).ok()
}

/// Unit declared by the model file, as its driver recorded it. A model whose manifest does not
/// say it is in metres, like glTF.
fn unit_meters(manifest: &Value) -> f64 {
    manifest["source"]["files"][0]["originalUnitMeters"]
        .as_f64()
        .filter(|unit| unit.is_finite() && *unit > 0.0)
        .unwrap_or(1.0)
}
