//! The scene a world stage publishes: the source scene with the flattened materials of the HLOD
//! actors added, each actor's glTF material rank in it, and the textures' previews.
use super::*;

/// The published scene with its flattened materials added and each actor's glTF material rank in
/// it, beside the textures' previews.
type PublishedMaterials = ((Value, Vec<usize>), Vec<crate::texture::TexturePreview>);

/// The scene `published` with the flattened materials of `actors` added, and each actor's glTF
/// material rank in it, with the textures' chains: an actor wearing its own flattened material has
/// it published (`products` gaining each image whose chain lacks a level: a whole chain stands in
/// for its source), the others wear a material of the scene (`builds::Wears`), glTF's default
/// material written out once for a source that names none.
pub(super) fn published_materials(
    actors: Vec<builds::Actor>,
    (cells, published, directory): (&CellMembers, &Value, &Path),
    products: &mut Vec<Product>,
) -> Result<PublishedMaterials> {
    use crate::hlod::flatten::bake::publish::{self, Image, Published};
    // Per actor, `None` for its own material, else the scene's it wears — its glTF rank, `None`
    // for glTF's default.
    let mut flattened: Vec<Published> = Vec::new();
    let mut wears: Vec<Option<Option<u64>>> = Vec::with_capacity(actors.len());
    for actor in actors {
        match actor.wears {
            builds::Wears::Flattened {
                images,
                double_sided,
                sky,
            } => {
                let level = cells.tree[actor.cell].actor_level;
                let name = format!("HLOD {level} cell {}", actor.cell);
                flattened.push(Published {
                    name,
                    images,
                    double_sided,
                    sky,
                });
                wears.push(None);
            }
            builds::Wears::Merged(material) => wears.push(Some(material)),
        }
    }
    let name = |material: &Published, image: &Image| {
        format!(
            "{}-{}.png",
            material.name.replace(' ', "-").to_lowercase(),
            image.role.name()
        )
    };
    for material in &flattened {
        for image in &material.images {
            if let Some(png) = &image.png {
                products.push(product(directory, &name(material, image), png)?);
            }
        }
    }
    let mut scene = published.clone();
    let (flat_ranks, previews) = publish::place(&mut scene, &mut flattened, &name);
    // Each actor's glTF material, by its rank: its own flattened one, or the scene's it wears.
    let mut flat_ranks = flat_ranks.into_iter();
    let mut default = None;
    let mut ranks: Vec<usize> = Vec::with_capacity(wears.len());
    for worn in wears {
        let rank = match worn {
            None => flat_ranks.next().expect("a rank per flattened material"),
            Some(Some(id)) => id as usize,
            Some(None) => *default.get_or_insert_with(|| publish::default_material(&mut scene)),
        };
        ranks.push(rank);
    }
    Ok(((scene, ranks), previews))
}
