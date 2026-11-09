//! The files a poured model names of its own, named from the directory the scene is served from.
use super::*;
use crate::compiler::lights::LIGHTS_EXTENSION;
use crate::compiler::materials::relative_image_uri;
use crate::light_profile::PROFILE_POINTER;

/// Names the files model `gltf` names of its own (`own`) from `prefix`, the folder it lies in as
/// the scene serves them. Where it lies outside it (an archive's, in the cache), the scene would
/// draw nothing of them: each is left out — an image's URI, a light's profile, a node's volume —,
/// their count yielded for the placing driver to tell. A `data:` or absolute URI names its file
/// wherever the scene is served.
pub(super) fn serve(gltf: &mut Value, prefix: Option<String>) -> usize {
    match prefix {
        // A model at the served directory's top names its files as the scene does.
        Some(prefix) if prefix.is_empty() => 0,
        Some(prefix) => {
            for (file, _) in own(gltf) {
                if let Some(Value::String(uri)) = gltf.pointer_mut(&file) {
                    *uri = format!("{prefix}/{uri}");
                }
            }
            0
        }
        None => {
            let files = own(gltf);
            for (_, carrier) in &files {
                remove(gltf, carrier);
            }
            files.len()
        }
    }
}

/// Removes the field `pointer` names in `value`, if any.
fn remove(value: &mut Value, pointer: &str) {
    let Some((parent, key)) = pointer.rsplit_once('/') else {
        return;
    };
    if let Some(fields) = value.pointer_mut(parent).and_then(Value::as_object_mut) {
        fields.remove(key);
    }
}

/// The files model `gltf` names of its own by a relative URI — its images', its lights' profiles,
/// its nodes' volumes —, which the scene serves from where the model lies: each the pointer to its
/// URI, then to what carries it, which leaves with the file (a node's whole volume).
fn own(gltf: &Value) -> Vec<(String, String)> {
    let lights = format!("/extensions/{LIGHTS_EXTENSION}/lights");
    let volume = format!("/extensions/{}", crate::sparse_volume::EXTENSION);
    let volume_uri = format!("{volume}/uri");
    let fields = [
        ("/images", "/uri", "/uri"),
        (lights.as_str(), PROFILE_POINTER, PROFILE_POINTER),
        ("/nodes", volume_uri.as_str(), volume.as_str()),
    ];
    let mut files = Vec::new();
    for (table, field, carrier) in fields {
        let rows = (gltf.pointer(table).and_then(Value::as_array))
            .into_iter()
            .flatten();
        for (at, row) in rows.enumerate() {
            let uri = row.pointer(field).and_then(Value::as_str);
            if uri.is_some_and(relative_image_uri) {
                files.push((
                    format!("{table}/{at}{field}"),
                    format!("{table}/{at}{carrier}"),
                ));
            }
        }
    }
    files
}
