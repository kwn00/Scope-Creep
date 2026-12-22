//! Scope Creep light baker: see README.md and docs/GRAPHICS.md §3–4.
pub mod bvh;
pub mod cache;
pub mod integrate;
pub mod lightmap;
pub mod lights;
pub mod math;
pub mod scene;
pub mod vertex;
pub mod view;
pub mod volume;
#[cfg(test)]
mod synth;
#[cfg(test)]
mod receiver_tests;
#[cfg(test)]
mod tests;
