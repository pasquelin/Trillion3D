//! Models referenced by the scene, imported by the driver of their format (`pour`), once each,
//! by the file the GUID names; each keeps its mesh-bearing nodes, scaled by its import settings.
use super::*;
use crate::plugins::scene::pour::{pour, Unpoured};
use std::collections::HashMap;

#[derive(Default)]
pub(super) struct Models {
    imported: HashMap<PathBuf, Option<Parts>>,
    metas: HashMap<PathBuf, Rc<ModelImport>>,
    /// The first model whose reading refuses the job (a required extension, the budget): left
    /// out, it would be an image lost, so the scene is refused once its walk ends.
    pub(super) refused: Option<CompilerError>,
}

impl Models {
    /// Mesh-bearing nodes of this model, poured into the scene on first request.
    pub(super) fn parts(&mut self, asset: &Path, world: &mut World<'_>) -> Option<Parts> {
        if let Some(parts) = self.imported.get(asset) {
            return parts.clone();
        }
        // A scene already refused reads no more model: the walk ends on its refusal.
        if self.refused.is_some() {
            return None;
        }
        let meta = self.meta(asset);
        let parts = import(asset, world, &meta).unwrap_or_else(|refusal| {
            self.refused.get_or_insert(refusal);
            None
        });
        self.imported.insert(asset.to_path_buf(), parts.clone());
        parts
    }

    /// Import settings declared by this model's `.meta`, read once.
    pub(super) fn meta(&mut self, asset: &Path) -> Rc<ModelImport> {
        self.metas
            .entry(asset.to_path_buf())
            .or_insert_with(|| Rc::new(meta::read(&meta_of(asset))))
            .clone()
    }
}

/// The model's parts, none when it is not read (counted), `Err` when its reading refuses the job.
fn import(
    asset: &Path,
    world: &mut World<'_>,
    meta: &ModelImport,
) -> std::result::Result<Option<Parts>, CompilerError> {
    let source_dir = &world.project.source_dir;
    match pour(asset, world.request, world.scene, source_dir) {
        Ok(poured) => {
            // An archived model's files lie in the cache, which the scene does not serve.
            if poured.unserved > 0 {
                let note = format!("{}: {} files it names", asset.display(), poured.unserved);
                (world.scene.report).add_count("unity-model-files-unserved", poured.unserved);
                world.scene.report.notes.push(note);
            }
            let matrices = model_matrices(&poured.gltf, world.scene);
            // Nodes that are no array do not compose, counted with the hierarchy
            // (`model_matrices`): the model gives no part.
            let nodes = mesh_nodes(&poured.gltf, &poured.meshes, &matrices).unwrap_or_default();
            Ok(Some(scaled(Parts { nodes }, meta.scale(poured.unit))))
        }
        Err(unpoured) => {
            let (code, note) = match unpoured {
                Unpoured::Refused(refusal) => return Err(refusal),
                Unpoured::FormatUnknown(note) => ("unity-model-format-unknown", note),
                Unpoured::NestedScene(refusal) => ("unity-model-nested-scene", refusal.message),
                Unpoured::ImportFailed(note) => ("unity-model-import-failed", note),
                Unpoured::BufferUnreadable(note) => ("unity-model-buffer-unreadable", note),
            };
            world.scene.report.add(code);
            world.scene.report.notes.push(note);
            Ok(None)
        }
    }
}

/// Applies the model's import scale factor: geometry stays exactly that its driver yielded,
/// only the transform of each poured node scales it. The matrix being column-major, scaling
/// rows `x`, `y` and `z` leaves the last row intact.
fn scaled(parts: Parts, scale: f64) -> Parts {
    if scale == 1.0 {
        return parts;
    }
    let nodes = parts
        .nodes
        .into_iter()
        .map(|(name, matrix, mesh)| {
            let matrix = match matrix.as_array().filter(|values| values.len() == 16) {
                Some(values) => json!(values
                    .iter()
                    .enumerate()
                    .map(|(rank, value)| {
                        let value = value.as_f64().unwrap_or(0.0);
                        if rank % 4 == 3 {
                            value
                        } else {
                            value * scale
                        }
                    })
                    .collect::<Vec<f64>>()),
                None => json!([
                    scale, 0.0, 0.0, 0.0, 0.0, scale, 0.0, 0.0, 0.0, 0.0, scale, 0.0, 0.0, 0.0,
                    0.0, 1.0
                ]),
            };
            (name, matrix, mesh)
        })
        .collect();
    Parts { nodes }
}
