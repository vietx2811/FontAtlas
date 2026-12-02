//! Tra cứu và lọc trên danh mục đã nạp (bộ nhớ, không mạng).

use std::collections::HashMap;

use crate::catalog::{Catalog, Family};

#[derive(Debug, Clone, Default)]
pub struct Query {
    /// Khớp một phần, không phân biệt hoa thường, trên tên họ và tên nhà thiết kế.
    pub text: Option<String>,
    pub category: Option<String>,
    pub license: Option<String>,
    /// Phải có đủ mọi subset.
    pub subsets: Vec<String>,
    pub vietnamese: bool,
    /// Phải có đủ mọi trục (tag).
    pub axes: Vec<String>,
}

pub struct Index {
    pub catalog: Catalog,
    by_name: HashMap<String, usize>,
    by_ps: HashMap<String, usize>,
}

/// Chữ thường, bỏ mọi ký tự không phải chữ/số: "Open Sans" = "OpenSans" = "open-sans".
pub fn norm(s: &str) -> String {
    s.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect()
}

impl Index {
    pub fn new(catalog: Catalog) -> Self {
        let mut by_name = HashMap::new();
        let mut by_ps = HashMap::new();
        for (i, f) in catalog.families.iter().enumerate() {
            by_name.entry(norm(&f.family)).or_insert(i);
            for s in &f.styles {
                if !s.post_script_name.is_empty() {
                    by_ps.entry(s.post_script_name.to_lowercase()).or_insert(i);
                }
            }
        }
        Self { catalog, by_name, by_ps }
    }

    pub fn family(&self, name: &str) -> Option<&Family> {
        self.by_name.get(&norm(name)).map(|&i| &self.catalog.families[i])
    }

    /// Font thiếu → họ trong danh mục: PostScript name trước; rồi tên họ; rồi phần PostScript trước dấu `-`
    /// (font biến thiên có instance như `Inter-Bold` không nằm trong METADATA).
    pub fn lookup_missing(&self, ps: Option<&str>, family: Option<&str>) -> Option<&Family> {
        if let Some(p) = ps
            && let Some(&i) = self.by_ps.get(&p.to_lowercase())
        {
            return Some(&self.catalog.families[i]);
        }
        if let Some(f) = family.and_then(|f| self.family(f)) {
            return Some(f);
        }
        ps.and_then(|p| p.split('-').next()).and_then(|stem| self.family(stem))
    }

    /// Chỉ số họ khớp, theo thứ tự danh mục (đã sắp theo tên).
    pub fn search(&self, q: &Query) -> Vec<usize> {
        let text = q.text.as_deref().map(str::trim).filter(|t| !t.is_empty()).map(str::to_lowercase);
        self.catalog
            .families
            .iter()
            .enumerate()
            .filter(|(_, f)| {
                text.as_ref().is_none_or(|t| f.family.to_lowercase().contains(t) || f.designers.iter().any(|d| d.to_lowercase().contains(t)))
                    && q.category.as_ref().is_none_or(|c| f.category.eq_ignore_ascii_case(c))
                    && q.license.as_ref().is_none_or(|l| f.license.eq_ignore_ascii_case(l))
                    && (!q.vietnamese || f.vietnamese)
                    && q.subsets.iter().all(|s| f.subsets.contains(s))
                    && q.axes.iter().all(|a| f.axes.iter().any(|x| &x.tag == a))
            })
            .map(|(i, _)| i)
            .collect()
    }
}
