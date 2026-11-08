//! A model a scene places, imported by the driver of its format and poured into the scene.
//!
//! A scene driver that places models (Unity's, the world's) reads no mesh: it asks the registry
//! which driver recognises the model's file, has it produce its intermediate scene, then pours
//! that into its own, its tables' ranks shifted (`tables`, `retarget`). A model is imported once,
//! whatever the number of placements that cite it; a scene that places models is no model of
//! another (`PLACING`): a world and a Unity scene naming each other would place each other forever.
use super::convert::{tables::media::relative_under, SceneTables};
use super::*;
use crate::compiler::source::decoded_document;
use crate::compiler::source::load::{compressed::Budget, EXTENSION_NOT_IMPLEMENTED};
use crate::{hash_file, CompilerError};
use std::fs;

mod retarget;
mod tables;

pub(super) use retarget::{retarget, Rule};
pub(super) use tables::{array, index};

/// A poured model: its glTF as its driver yielded it, the scene rank of each of its meshes, the
/// unit its file declares, in metres (its geometry is already in metres: a record), and whether
/// its images lie under the scene's served root (an archive's extracted ones do not).
pub(super) struct Poured {
    pub(super) gltf: Value,
    pub(super) meshes: Vec<usize>,
    pub(super) unit: f64,
    pub(super) served: bool,
}

/// Why a model was not poured, the placing driver saying it under its own codes.
pub(super) enum Unpoured {
    /// No driver reads it; the note names it.
    FormatUnknown(String),
    /// It is a scene that places models itself (`PLACING`).
    NestedScene,
    /// Its driver refused it: the refusal's code, and a note naming it.
    ImportFailed(&'static str, String),
    /// Its reading refused it — a required extension, the budget —: the job's refusal, a model
    /// left out being an image lost.
    Refused(CompilerError),
    /// Its conversion does not read back; the note names why, when known.
    BufferUnreadable(Option<String>),
}

impl Unpoured {
    /// The note naming the model, if any.
    pub(super) fn note(self) -> Option<String> {
        match self {
            Self::FormatUnknown(note) | Self::ImportFailed(_, note) => Some(note),
            Self::Refused(error) => Some(error.message),
            Self::BufferUnreadable(note) => note,
            Self::NestedScene => None,
        }
    }

    /// The refusal of model `name`'s reading, or of its driver (`driver`): what refuses the job —
    /// a required extension or version, the budget (the job's, a `.blend`'s own), a cancellation —
    /// refuses it, a model left out being an image lost; a reading that does not read back is
    /// counted, a driver's own refusal keeps its code.
    fn of(name: &str, error: CompilerError, driver: bool) -> Self {
        let note = format!("{name}: {} {}", error.code, error.message);
        match error.code {
            "UNSUPPORTED_EXTENSION"
            | "UNSUPPORTED_VERSION"
            | "RAM_ADMISSION_BUDGET_EXCEEDED"
            | "blend-too-large"
            | crate::CANCELLED => Self::Refused(CompilerError::new(
                error.code,
                format!("{name}: {}", error.message),
            )),
            code if driver => Self::ImportFailed(code, note),
            _ => Self::BufferUnreadable(Some(note)),
        }
    }
}

/// The drivers that place models (`pour`): none of them is a model of another.
const PLACING: [&str; 2] = ["unity", "world"];

/// Imports `asset` by its own driver and pours it into `scene`; `source_dir` names the root the
/// scene's images are served from. A model a placing driver reads (`PLACING`) is refused; a
/// cancelled job's model is not poured either: the caller checks cancellation.
pub(super) fn pour(
    asset: &Path,
    request: &SceneRequest<'_>,
    scene: &mut SceneTables,
    source_dir: &Path,
) -> std::result::Result<Poured, Unpoured> {
    let name = (asset.file_name().unwrap_or_default().to_string_lossy()).to_string();
    let Ok(Routed::Driver(plugin, inputs)) = route(asset) else {
        return Err(Unpoured::FormatUnknown(format!("model not read: {name}")));
    };
    // A scene that places models places none of the drivers that place models: a world and a
    // Unity scene naming each other would place each other without end.
    if PLACING.contains(&plugin.name()) {
        return Err(Unpoured::NestedScene);
    }
    let nested = request.nested(asset, &inputs);
    let prepared = (plugin.prepare(&nested)).map_err(|error| Unpoured::of(&name, error, true))?;
    let images = prepared.images(asset);
    let (directory, file, key) =
        location(&prepared, asset).ok_or(Unpoured::BufferUnreadable(None))?;
    // The manifest the model's driver wrote carries the file unit and its report. A model read
    // in place writes none: its directory is the source's, not a conversion.
    let manifest = match prepared {
        PreparedScene::Converted { .. } => read_manifest(&directory),
        _ => None,
    };
    let unit = manifest.as_ref().map_or(1.0, unit_meters);
    if let Some(manifest) = &manifest {
        merge_report(manifest, &name, scene);
    }
    let budget = Budget {
        limit: request.ram_budget,
        cancelled: request.cancelled,
    };
    let (gltf, binary, skipped) = decoded_document(&directory.join(&file), &budget)
        .map_err(|error| Unpoured::of(&name, error, false))?;
    scene.report.add_count(EXTENSION_NOT_IMPLEMENTED, skipped);
    // The model's images are named relative to where they lie; the scene serves them from the
    // root given to the compiler, so they take that path. Images lying outside it (an archive's,
    // extracted in the cache) keep the model's folder, as a placing driver that serves none.
    let served = relative_under(source_dir, &images);
    let folder = served
        .clone()
        .or_else(|| relative_under(source_dir, asset.parent()?));
    let prefix = folder
        .map(|relative| crate::support::uri::encode_relative(Path::new(&relative)))
        .unwrap_or_default();
    let meshes = tables::merge(&gltf, binary.bytes(), &prefix, scene);
    scene.read_model(&name, plugin.name(), &key);
    scene.count("models", 1);
    Ok(Poured {
        gltf,
        meshes,
        unit,
        served: served.is_some(),
    })
}

/// Where a prepared model's glTF lies: its directory, its file, and the key its bytes give.
fn location(prepared: &PreparedScene, asset: &Path) -> Option<(PathBuf, String, String)> {
    Some(match prepared {
        PreparedScene::Converted { directory, .. } => (
            directory.clone(),
            "model.gltf".to_string(),
            (directory.file_name()?.to_string_lossy()).to_string(),
        ),
        PreparedScene::InPlace(file) => (
            asset.parent()?.to_path_buf(),
            file.clone(),
            hash_file(asset).ok()?,
        ),
        PreparedScene::Extracted { directory, file } => {
            (directory.clone(), file.clone(), hash_file(asset).ok()?)
        }
        PreparedScene::Manifest => return None,
    })
}

/// What the model's driver could not yield also belongs to the scene that cites it: its codes
/// come up under their own name — two models missing the same thing add up — and its notes take
/// the model's name, otherwise one would not know which they speak of.
fn merge_report(manifest: &Value, name: &str, scene: &mut SceneTables) {
    let counts = manifest["unsupported"].as_object().into_iter().flatten();
    let notes = manifest["notes"].as_array().into_iter().flatten();
    scene.report.merge(
        counts.filter_map(|(code, count)| Some((code.as_str(), count.as_u64()? as usize))),
        notes.filter_map(|note| Some(format!("{name}: {}", note.as_str()?))),
    );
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

#[cfg(test)]
mod tests {
    use super::*;

    // Behaviour: what refuses the job — a required extension or version, the budget, its own or a
    // `.blend`'s, a cancellation — refuses it, from the driver or the reading; a driver's other
    // refusal keeps its code, a reading's other refusal is a file that does not read back.
    #[test]
    fn a_model_left_out_for_the_budget_refuses_the_job() {
        let refusing = [
            "UNSUPPORTED_EXTENSION",
            "UNSUPPORTED_VERSION",
            "RAM_ADMISSION_BUDGET_EXCEEDED",
        ];
        for code in refusing
            .into_iter()
            .chain(["blend-too-large", crate::CANCELLED])
        {
            for driver in [true, false] {
                let of = Unpoured::of("m.glb", CompilerError::new(code, "why"), driver);
                assert!(
                    matches!(of, Unpoured::Refused(ref e) if e.code == code),
                    "{code}"
                );
            }
        }
        let of = Unpoured::of("m.fbx", CompilerError::new("IMPORT_ERROR", "why"), true);
        assert!(matches!(of, Unpoured::ImportFailed("IMPORT_ERROR", _)));
        let of = Unpoured::of("m.glb", CompilerError::new("INVALID_SOURCE", "why"), false);
        assert!(matches!(of, Unpoured::BufferUnreadable(Some(_))));
    }
}
