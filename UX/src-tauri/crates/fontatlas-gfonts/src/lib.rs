//! Google Fonts trực tuyến. Đặc tả: docs/superpowers/specs/2026-12-02-online-sources-design.md.
//! Nguồn duy nhất là repo công khai `google/fonts` (không khoá API). Crate này không phụ thuộc Tauri/store.

pub mod build;
pub mod cache;
pub mod config;
pub mod fetch;
pub mod catalog;
pub mod http;
pub mod install;
pub mod preview;
pub mod tags;
pub mod index;
pub mod textproto;

pub use catalog::{Axis, Catalog, FileEntry, Family, Style, SCHEMA_VERSION};
