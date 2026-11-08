//! Models referenced by the scene, imported by the driver of their format (`pour`), once each,
//! by the file the GUID names; each keeps its mesh-bearing nodes, scaled by its import settings.
use super::*;
use crate::plugins::scene::pour::{pour, Unpoured};
use std::collections::HashMap;

#[derive(Default)]
pub(super) struct Models {
    imported: HashMap<PathBuf, Option<Parts>>,
    metas: HashMap<PathBuf, Rc<ModelImport>>,
}

impl Models {
    /// Mesh-bearing nodes of this model, poured into the scene on first request.
    pub(super) fn parts(&mut self, asset: &Path, world: &mut World<'_>) -> Option<Parts> {
        let meta = self.meta(asset);
        self.imported
            .entry(asset.to_path_buf())
            .or_insert_with(|| import(asset, world, &meta))
            .clone()
    }

    /// Import settings declared by this model's `.meta`, read once.
    pub(super) fn meta(&mut self, asset: &Path) -> Rc<ModelImport> {
        self.metas
            .entry(asset.to_path_buf())
            .or_insert_with(|| Rc::new(meta::read(&meta_of(asset))))
            .clone()
    }
}

fn import(asset: &Path, world: &mut World<'_>, meta: &ModelImport) -> Option<Parts> {
    let source_dir = &world.project.source_dir;
    match pour(asset, world.request, world.scene, source_dir, NAME) {
        Ok(poured) => {
            let matrices = model_matrices(&poured.gltf, world.scene);
            let nodes = mesh_nodes(&poured.gltf, &poured.meshes, &matrices);
            Some(scaled(Parts { nodes }, meta.scale(poured.unit)))
        }
        Err(Unpoured { code, note }) => {
            world.scene.report.add(match code {
                "format-unknown" => "unity-model-format-unknown",
                "nested-scene" => "unity-model-nested-scene",
                "import-failed" => "unity-model-import-failed",
                _ => "unity-model-buffer-unreadable",
            });
            world.scene.report.notes.extend(note);
            None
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
