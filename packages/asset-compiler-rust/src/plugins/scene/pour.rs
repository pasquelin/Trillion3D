//! A model a scene places, imported by the driver of its format and poured into the scene.
//!
//! A scene driver that places models (Unity's, the world's) reads no mesh: it asks the registry
//! which driver recognises the model's file, has it produce its intermediate scene, then pours
//! that into its own, its tables' ranks shifted (`tables`, `retarget`). A model is imported once,
//! whatever the number of placements that cite it; a scene that places models is no model of
//! another (`ScenePlugin::places_models`, `NESTED_SCENE`): a world and a Unity scene naming each
//! other would place each other forever.
use super::convert::{tables::media::relative_under, SceneTables};
use super::*;
use crate::compiler::source::decoded_document;
use crate::compiler::source::load::{compressed::Budget, EXTENSION_NOT_IMPLEMENTED};
use crate::compiler::source::mapped::Binary;
use crate::texture::cutouts;
use crate::CompilerError;
use std::fs;

mod files;
mod retarget;
mod tables;

pub(super) use retarget::{retarget, Rule};
pub(super) use tables::{index, lacks, merge_entries, merged, UNMAPPED};

/// A poured model: its glTF as its driver yielded it, the tables it poured moved into the scene
/// (`tables::merge`); the scene rank of each of its meshes and accessors, the unit its file
/// declares, in metres (its geometry is already in metres: a record), whether its clips may fade
/// a material, and how many of the files it names the scene does not serve (`files::serve`).
pub(super) struct Poured {
    pub(super) gltf: Value,
    pub(super) meshes: Vec<usize>,
    /// The scene rank of each model accessor: a skin's, a clip's, an instancing's.
    pub(super) accessors: Vec<usize>,
    pub(super) unit: f64,
    /// Whether the model declares that its clips write materials' factors over a material that
    /// blends an image (`cutouts::animates_factors`, `cutouts::fades`), read before its materials
    /// are poured: the cutouts keep such a material blended, which a scene placing it would not.
    pub(super) fades: bool,
    /// The files it names that lie outside the served directory, left out (an archive's).
    pub(super) unserved: usize,
}

/// Why a model was not poured, the placing driver saying it under its own codes.
pub(super) enum Unpoured {
    /// No driver reads it; the note names it.
    FormatUnknown(String),
    /// It is a scene that places models itself (`ScenePlugin::places_models`).
    NestedScene(CompilerError),
    /// Its driver refused it, or it names a row it does not hold: a note naming it and why.
    ImportFailed(String),
    /// Its reading stops the job — the job's budget, a `.blend`'s among it, a cancellation —: what
    /// the job refuses, whatever model meets it. Any other model that does not read is left out,
    /// told.
    Refused(CompilerError),
    /// Its conversion does not read back; the note names why, when known.
    BufferUnreadable(String),
}

impl Unpoured {
    /// The refusal of model `name`'s reading, or of its driver (`driver`): the job's budget — the
    /// admission's, a `.blend`'s (`blend-too-large`) — and a cancellation stop the job, so a world
    /// never holds a model or not by its budget and its actors' order; any other leaves the model
    /// out, told — a driver's refusal with its code, a reading's as one that does not read back,
    /// its code in the note.
    fn of(name: &str, error: CompilerError, driver: bool) -> Self {
        let note = format!("{name}: {} {}", error.code, error.message);
        match error.code {
            NESTED_SCENE => Self::NestedScene(error),
            "RAM_ADMISSION_BUDGET_EXCEEDED" | "blend-too-large" | crate::CANCELLED => {
                Self::Refused(CompilerError::new(
                    error.code,
                    format!("{name}: {}", error.message),
                ))
            }
            _ if driver => Self::ImportFailed(note),
            _ => Self::BufferUnreadable(note),
        }
    }
}

/// The refusal of `source`, a scene that places models, as a model another places.
pub(in crate::plugins::scene) fn nested_scene(source: &Path) -> CompilerError {
    let name = source.file_name().unwrap_or_default().to_string_lossy();
    CompilerError::new(
        NESTED_SCENE,
        format!("{name} places models itself (a world, a Unity scene): it is no model of another"),
    )
}

/// The code of a scene placing models given as a model of another (`nested_scene`).
pub(in crate::plugins::scene) const NESTED_SCENE: &str = "NESTED_SCENE";

/// Imports `asset` by its own driver and pours it into `scene`; `source_dir` names the root the
/// scene's images are served from. A model a driver that places models reads is refused
/// (`SceneRequest::prepare`), given directly or held in an archive, before anything of it is
/// converted; a cancelled job's model is not poured either: the caller checks cancellation.
pub(super) fn pour(
    asset: &Path,
    request: &SceneRequest<'_>,
    scene: &mut SceneTables,
    source_dir: &Path,
) -> std::result::Result<Poured, Unpoured> {
    let name = name_under(source_dir, asset);
    let (plugin, inputs) = driver(asset, &name)?;
    // A model is read within what the scene's models leave of the job's budget, its driver's
    // conversion as its decoding.
    let nested = SceneRequest {
        placed: true,
        ram_budget: request.ram_budget.saturating_sub(scene.bin.bytes.len()),
        ..request.nested(asset, &inputs)
    };
    let refused = |error| Unpoured::of(&name, error, true);
    let prepared = nested.prepare(plugin).map_err(refused)?;
    let images = prepared.images(asset);
    let (directory, file, converted) = location(&prepared, (asset, request.cache))
        .ok_or_else(|| Unpoured::BufferUnreadable(format!("{name}: does not read back")))?;
    let budget = Budget {
        limit: nested.ram_budget,
        cancelled: request.cancelled,
    };
    // A converted model is named by its conversion's key; one read in place by its bytes, its
    // buffers' among them, read with it.
    let decoded = decoded_document(&directory.join(file), &budget, converted)
        .map_err(|error| Unpoured::of(&name, error, false))?;
    let (mut gltf, binary, key) = (decoded.g, decoded.binary, decoded.key);
    // A model naming a row it lacks is left out, as compiling it alone refuses it.
    let unread = |why| Unpoured::ImportFailed(format!("{name}: {why}"));
    let cited = tables::cited(&gltf, (binary.bytes(), scene.bin.bytes.len())).map_err(unread)?;
    admitted(&budget, (&binary, cited.bytes), &name)?;
    let unserved = files::serve(&mut gltf, image_prefix(source_dir, &images));
    let fades = cutouts::animates_factors(&gltf) && cutouts::fades(&gltf);
    // Its rows already poured are taken back when one names a row it lacks.
    let mark = scene.mark();
    let merged = tables::merge(&mut gltf, cited, scene);
    let (meshes, accessors) = merged.map_err(|why| {
        scene.roll_back(mark);
        unread(why)
    })?;
    // What the model's reading reports belongs to the scene once its rows are poured, not before.
    let unit = converted_unit(&prepared, directory, &name, scene);
    (scene.report).add_count(EXTENSION_NOT_IMPLEMENTED, decoded.skipped);
    scene.read_model(&name, plugin.name(), &key);
    scene.count("models", 1);
    Ok(Poured {
        gltf,
        meshes,
        accessors,
        unit,
        fades,
        unserved,
    })
}

/// Whether the scene's binary stays under the job's budget (`budget`, what its models' binaries
/// leave of it) once model `name`'s cited views are copied into it (`copied` bytes, `Cited`): the
/// plan would refuse it later (`plan_buffers` commits the scene's binary), and nothing more of it
/// is read. A decoded `binary` is held while they are copied, its bytes counted too; a mapped one
/// is its file's.
fn admitted(
    budget: &Budget,
    (binary, copied): (&Binary, usize),
    name: &str,
) -> std::result::Result<(), Unpoured> {
    let held = match binary {
        Binary::Owned(bytes) => bytes.len(),
        _ => 0,
    };
    (budget.admit(held.saturating_add(copied))).map_err(|error| Unpoured::of(name, error, false))
}

/// The driver that reads model `asset`, named `name`, and the files it claims: none when the router
/// finds none, its reason told.
fn driver(
    asset: &Path,
    name: &str,
) -> std::result::Result<(&'static dyn ScenePlugin, Vec<PathBuf>), Unpoured> {
    match route(asset) {
        Ok(Routed::Driver(plugin, inputs)) => Ok((plugin, inputs)),
        routed => {
            let why = (routed.err()).map_or(String::new(), |e| format!(" ({})", e.message));
            Err(Unpoured::FormatUnknown(format!(
                "model not read: {name}{why}"
            )))
        }
    }
}

/// The name of `path` under `root`: its path from it, so that two files of one name in two folders
/// are two names — a model's in the scene's files and notes, from the served root; a conversion's
/// key, from the cache —; its file's name where it lies outside.
fn name_under(root: &Path, path: &Path) -> String {
    relative_under(root, path)
        .unwrap_or_else(|| (path.file_name().unwrap_or_default().to_string_lossy()).to_string())
}

/// The file unit of model `name` its driver converted (`prepared`, into `directory`), the report it
/// wrote added to the scene's: the manifest the driver wrote carries both, which a poured model
/// alone adds. A model read in place writes none — its directory is the source's, not a
/// conversion —: its unit is the metre.
fn converted_unit(
    prepared: &PreparedScene,
    directory: &Path,
    name: &str,
    scene: &mut SceneTables,
) -> f64 {
    let PreparedScene::Converted { .. } = prepared else {
        return 1.0;
    };
    let Some(manifest) = read_manifest(directory) else {
        return 1.0;
    };
    merge_report(&manifest, name, scene);
    unit_meters(&manifest)
}

/// The path model images lying in `images` take in the scene: their path from the root given to
/// the compiler (`source_dir`), which serves them; none where they lie outside it (an archive's,
/// extracted in the cache).
fn image_prefix(source_dir: &Path, images: &Path) -> Option<String> {
    let served = relative_under(source_dir, images)?;
    Some(crate::support::uri::encode_relative(Path::new(&served)))
}

/// Where a prepared model's glTF lies: its directory, its file, and for a conversion its key.
fn location<'a>(
    prepared: &'a PreparedScene,
    (asset, cache): (&'a Path, &Path),
) -> Option<(&'a Path, &'a str, Option<String>)> {
    Some(match prepared {
        // Named by where it lies in the cache, which its content keys: a conversion's folder, or
        // the folder an archive that shipped its intermediate scene was extracted to.
        PreparedScene::Converted { directory, .. } => {
            (directory, "model.gltf", Some(name_under(cache, directory)))
        }
        PreparedScene::InPlace(file) => (asset.parent()?, file, None),
        PreparedScene::Extracted { directory, file } => (directory, file, None),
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
mod tests;
