//! Đọc và sửa mục `fontatlas` trong file cấu hình (JSON/JSONC, TOML), giữ nguyên phần còn lại. Hàm thuần, không đụng đĩa.
//! Mọi bản sửa đều được đối chiếu về nghĩa với bản gốc; lệch hoặc không chắc thì `Unreadable` (không ghi gì).
use std::path::Path;

use jsonc_parser::ParseOptions;
use jsonc_parser::cst::{CstInputValue, CstNode, CstObject, CstRootNode};
use serde_json::{Map, Value, json};
use toml_edit::{Array, DocumentMut, Item, Table, TableLike};

pub const SERVER: &str = "fontatlas";
pub const MCP_ARG: &str = "--mcp";
const SUFFIX: &str = "Font Atlas.app/Contents/MacOS/app";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Format {
    /// `typed`: Cursor cần thêm `type: "stdio"`.
    Json { typed: bool },
    Toml,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Entry {
    Absent,
    Ours { command: String },
    Foreign,
}

/// Không phân tích được, hoặc không sửa được một cách chắc chắn.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Unreadable;

type Res<T> = Result<T, Unreadable>;

/// "Của ta": lệnh kết thúc bằng bundle Font Atlas VÀ có đối số `--mcp`.
fn classify(command: Option<&str>, has_mcp: bool) -> Entry {
    match command {
        Some(c) if has_mcp && Path::new(c).ends_with(SUFFIX) => Entry::Ours { command: c.to_string() },
        _ => Entry::Foreign,
    }
}

/// CHỈ cho đường chỉ đọc: escape surrogate lẻ (`JSON.stringify` của Node vẫn ghi ra, vd emoji bị cắt trong lịch sử) được thay
/// bằng `\ufffd` trên bản sao, để một chuỗi như vậy không làm cả file thành không đọc được. Không dùng cho đường sửa file.
pub fn replace_lone_surrogates(text: &str) -> std::borrow::Cow<'_, str> {
    fn unit(b: &[u8], at: usize) -> Option<u16> {
        let esc = b.get(at..at + 6)?;
        if &esc[..2] != b"\\u" || !esc[2..].iter().all(u8::is_ascii_hexdigit) {
            return None;
        }
        u16::from_str_radix(std::str::from_utf8(&esc[2..]).ok()?, 16).ok()
    }
    let b = text.as_bytes();
    let mut lone = Vec::new();
    let mut i = 0;
    while i < b.len() {
        if b[i] != b'\\' {
            i += 1;
            continue;
        }
        i += match unit(b, i) {
            Some(0xD800..=0xDBFF) if matches!(unit(b, i + 6), Some(0xDC00..=0xDFFF)) => 12,
            Some(0xD800..=0xDFFF) => {
                lone.push(i);
                6
            }
            Some(_) => 6,
            // escape khác (kể cả `\\`): bỏ cả hai ký tự
            None => 2,
        };
    }
    if lone.is_empty() {
        return text.into();
    }
    let mut out = text.to_string();
    for at in lone {
        out.replace_range(at..at + 6, "\\ufffd");
    }
    out.into()
}

pub fn inspect(format: Format, text: &str) -> Res<Entry> {
    if text.starts_with('\u{feff}') {
        return Err(Unreadable);
    }
    match format {
        Format::Json { .. } => {
            let (_, value) = parse_json(text)?;
            match value.get("mcpServers") {
                None => Ok(Entry::Absent),
                Some(Value::Object(m)) => Ok(match m.get(SERVER) {
                    None => Entry::Absent,
                    Some(e) => classify(
                        e.get("command").and_then(Value::as_str),
                        e.get("args").and_then(Value::as_array).is_some_and(|a| a.iter().any(|x| x == MCP_ARG)),
                    ),
                }),
                Some(_) => Err(Unreadable),
            }
        }
        Format::Toml => {
            let doc = parse_toml(text)?;
            let Some(servers) = doc.get("mcp_servers") else { return Ok(Entry::Absent) };
            let servers = servers.as_table_like().ok_or(Unreadable)?;
            Ok(match servers.get(SERVER) {
                None => Entry::Absent,
                Some(item) => match item.as_table_like() {
                    None => Entry::Foreign,
                    Some(t) => classify(
                        t.get("command").and_then(Item::as_str),
                        t.get("args").and_then(Item::as_array).is_some_and(|a| a.iter().any(|x| x.as_str() == Some(MCP_ARG))),
                    ),
                },
            })
        }
    }
}

/// Nội dung mới có mục của ta trỏ tới `command`. `text = None`: chưa có file. Chỉ gọi khi mục đang vắng hoặc là của ta.
pub fn connect(format: Format, text: Option<&str>, command: &str) -> Res<String> {
    if let Some(t) = text
        && inspect(format, t)? == Entry::Foreign
    {
        return Err(Unreadable);
    }
    match format {
        Format::Json { typed } => match text {
            None => Ok(format!("{{\n  \"mcpServers\": {{\n{}\n  }}\n}}\n", json_snippet(typed, command, "    "))),
            Some(t) => json_connect(t, typed, command),
        },
        Format::Toml => toml_connect(text.unwrap_or(""), command),
    }
}

/// Nội dung mới đã bỏ mục `fontatlas`. Chỉ gọi khi mục là của ta.
pub fn disconnect(format: Format, text: &str) -> Res<String> {
    if !matches!(inspect(format, text)?, Entry::Ours { .. }) {
        return Err(Unreadable);
    }
    match format {
        Format::Json { .. } => json_disconnect(text),
        Format::Toml => toml_disconnect(text),
    }
}

/// Đúng đoạn mục `fontatlas` (để hiển thị trước khi xác nhận). Chỉ gồm lệnh và đối số của ta, không lấy gì thêm từ file.
pub fn snippet(format: Format, command: &str) -> String {
    match format {
        Format::Json { typed } => json_snippet(typed, command, ""),
        Format::Toml => {
            let mut args = Array::new();
            args.push(MCP_ARG);
            format!("[mcp_servers.{SERVER}]\ncommand = {}\nargs = {}", toml_edit::value(command), toml_edit::value(args))
        }
    }
}

/// Cả khối JSON `mcpServers` để dán vào cấu hình của một app MCP bất kỳ.
pub fn full_snippet(command: &str) -> String {
    format!("{{\n  \"mcpServers\": {{\n{}\n  }}\n}}", json_snippet(false, command, "    "))
}

fn json_snippet(typed: bool, command: &str, indent: &str) -> String {
    let kind = if typed { format!("{indent}  \"type\": \"stdio\",\n") } else { String::new() };
    format!(
        "{indent}\"{SERVER}\": {{\n{kind}{indent}  \"command\": {},\n{indent}  \"args\": [\"{MCP_ARG}\"]\n{indent}}}",
        Value::from(command)
    )
}

// ---------- JSON ----------

/// JSONC: chỉ nhận thêm chú thích và dấu phẩy thừa; mọi nới lỏng khác là file hỏng.
fn json_options() -> ParseOptions {
    ParseOptions {
        allow_comments: true,
        allow_trailing_commas: true,
        allow_loose_object_property_names: false,
        allow_missing_commas: false,
        allow_single_quoted_strings: false,
        allow_hexadecimal_numbers: false,
        allow_unary_plus_numbers: false,
        allow_bare_decimal_point_numbers: false,
        allow_non_finite_numbers: false,
        allow_extended_string_escapes: false,
    }
}

fn unique_keys(o: &CstObject) -> Res<()> {
    let mut seen = std::collections::HashSet::new();
    for p in o.properties() {
        if !seen.insert(p.decoded_name().ok_or(Unreadable)?) {
            return Err(Unreadable);
        }
    }
    Ok(())
}

/// Cây giữ định dạng + giá trị. Gốc phải là object; khoá trùng ở gốc, `mcpServers` hoặc mục của ta là không đọc được.
fn parse_json(text: &str) -> Res<(CstRootNode, Value)> {
    let root = CstRootNode::parse(text, &json_options()).map_err(|_| Unreadable)?;
    let top = root.object_value().ok_or(Unreadable)?;
    unique_keys(&top)?;
    if let Some(servers) = top.object_value("mcpServers") {
        unique_keys(&servers)?;
        if let Some(ours) = servers.object_value(SERVER) {
            unique_keys(&ours)?;
        }
    }
    let value = root.to_serde_value().ok_or(Unreadable)?;
    Ok((root, value))
}

/// Mọi chú thích của bản gốc còn đủ trong bản mới.
fn comments_kept(old: Vec<String>, mut new: Vec<String>) -> bool {
    old.iter().all(|c| new.iter().position(|n| n == c).map(|i| new.swap_remove(i)).is_some())
}

fn json_comments(root: &CstRootNode) -> Vec<String> {
    fn walk(node: CstNode, out: &mut Vec<String>) {
        if node.is_comment() {
            out.push(node.to_string());
        }
        for child in node.children() {
            walk(child, out);
        }
    }
    let mut out = Vec::new();
    for child in root.children() {
        walk(child, &mut out);
    }
    out
}

fn json_checked(old: &str, new: String, want: &Value) -> Res<String> {
    let (old, _) = parse_json(old)?;
    let (root, got) = parse_json(&new)?;
    if &got != want || !comments_kept(json_comments(&old), json_comments(&root)) {
        return Err(Unreadable);
    }
    Ok(new)
}

fn json_connect(text: &str, typed: bool, command: &str) -> Res<String> {
    let (root, mut want) = parse_json(text)?;
    let top = root.object_value().ok_or(Unreadable)?;
    let string = |s: &str| CstInputValue::String(s.to_string());
    if top.get("mcpServers").is_none() {
        top.ensure_multiline();
        top.append("mcpServers", CstInputValue::Object(Vec::new()));
        want.as_object_mut().ok_or(Unreadable)?.insert("mcpServers".into(), Value::Object(Map::new()));
    }
    let servers = top.object_value("mcpServers").ok_or(Unreadable)?;
    let want_servers = want.get_mut("mcpServers").and_then(Value::as_object_mut).ok_or(Unreadable)?;
    if let Some(ours) = servers.object_value(SERVER) {
        // nối lại: chỉ đổi lệnh, giữ những gì người dùng đã thêm vào mục
        ours.get("command").ok_or(Unreadable)?.set_value(string(command));
        want_servers.get_mut(SERVER).and_then(Value::as_object_mut).ok_or(Unreadable)?.insert("command".into(), command.into());
    } else {
        let mut entry = Vec::new();
        let mut value = Map::new();
        if typed {
            entry.push(("type".to_string(), string("stdio")));
            value.insert("type".into(), "stdio".into());
        }
        entry.push(("command".to_string(), string(command)));
        entry.push(("args".to_string(), CstInputValue::Array(vec![string(MCP_ARG)])));
        value.insert("command".into(), command.into());
        value.insert("args".into(), json!([MCP_ARG]));
        servers.ensure_multiline();
        servers.append(SERVER, CstInputValue::Object(entry));
        want_servers.insert(SERVER.into(), Value::Object(value));
    }
    json_checked(text, root.to_string(), &want)
}

fn json_disconnect(text: &str) -> Res<String> {
    let (root, mut want) = parse_json(text)?;
    let servers = root.object_value().and_then(|t| t.object_value("mcpServers")).ok_or(Unreadable)?;
    servers.get(SERVER).ok_or(Unreadable)?.remove();
    want.get_mut("mcpServers").and_then(Value::as_object_mut).ok_or(Unreadable)?.remove(SERVER);
    json_checked(text, root.to_string(), &want)
}

// ---------- TOML ----------

fn parse_toml(text: &str) -> Res<DocumentMut> {
    text.parse::<DocumentMut>().map_err(|_| Unreadable)
}

/// Giá trị TOML dưới dạng JSON, chỉ để đối chiếu về nghĩa.
fn toml_value(item: &Item) -> Value {
    fn scalar(v: &toml_edit::Value) -> Value {
        use toml_edit::Value as T;
        match v {
            T::String(s) => json!(s.value()),
            T::Integer(i) => json!(i.value()),
            T::Float(f) => json!(["float", f.value().to_string()]),
            T::Boolean(b) => json!(b.value()),
            T::Datetime(d) => json!(["datetime", d.value().to_string()]),
            T::Array(a) => Value::Array(a.iter().map(scalar).collect()),
            T::InlineTable(t) => Value::Object(t.iter().map(|(k, v)| (k.to_string(), scalar(v))).collect()),
        }
    }
    match item {
        Item::None => Value::Null,
        Item::Value(v) => scalar(v),
        Item::Table(t) => table_value(t),
        Item::ArrayOfTables(a) => Value::Array(a.iter().map(table_value).collect()),
    }
}

fn table_value(t: &Table) -> Value {
    Value::Object(t.iter().map(|(k, v)| (k.to_string(), toml_value(v))).collect())
}

fn toml_checked(old: &str, new: String, want: &mut Value) -> Res<String> {
    let mut got = table_value(parse_toml(&new)?.as_table());
    // bảng `mcp_servers` rỗng có thể không còn được in ra
    for v in [&mut got, want] {
        if let Some(m) = v.as_object_mut()
            && m.get("mcp_servers").and_then(Value::as_object).is_some_and(Map::is_empty)
        {
            m.remove("mcp_servers");
        }
    }
    if &got != want || !comments_kept(toml_comments(old), toml_comments(&new)) {
        return Err(Unreadable);
    }
    Ok(new)
}

/// Chú thích `#` (bỏ qua dấu `#` nằm trong chuỗi). Chỉ dùng trên văn bản đã phân tích được.
fn toml_comments(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut rest = text;
    'next: while let Some(c) = rest.chars().next() {
        if c == '#' {
            let end = rest.find('\n').unwrap_or(rest.len());
            out.push(rest[..end].trim_end().to_string());
            rest = &rest[end..];
            continue;
        }
        if c == '"' || c == '\'' {
            let long = if c == '"' { "\"\"\"" } else { "\'\'\'" };
            let quote = if rest.starts_with(long) { long } else { &long[..1] };
            let mut chars = rest[quote.len()..].char_indices();
            while let Some((i, x)) = chars.next() {
                if x == '\\' && c == '"' {
                    chars.next();
                } else if rest[quote.len() + i..].starts_with(quote) {
                    rest = &rest[quote.len() * 2 + i..];
                    continue 'next;
                }
            }
            break;
        }
        rest = &rest[c.len_utf8()..];
    }
    out
}

/// Giữ kiểu xuống dòng của bản gốc.
fn restore_newlines(old: &str, new: String) -> String {
    if old.contains("\r\n") { new.replace("\r\n", "\n").replace('\n', "\r\n") } else { new }
}

/// `mcp_servers` viết dạng bảng inline: không sửa.
fn servers_table(doc: &mut DocumentMut) -> Res<&mut Table> {
    doc.get_mut("mcp_servers").and_then(Item::as_table_mut).ok_or(Unreadable)
}

fn toml_connect(text: &str, command: &str) -> Res<String> {
    let mut doc = parse_toml(text)?;
    let mut want = table_value(doc.as_table());
    if doc.get("mcp_servers").is_none() {
        let mut t = Table::new();
        t.set_implicit(true);
        doc.insert("mcp_servers", Item::Table(t));
    }
    let has_content = !text.trim().is_empty();
    let servers = servers_table(&mut doc)?;
    let want_servers = want
        .as_object_mut()
        .ok_or(Unreadable)?
        .entry("mcp_servers")
        .or_insert_with(|| Value::Object(Map::new()))
        .as_object_mut()
        .ok_or(Unreadable)?;
    if servers.contains_key(SERVER) {
        let ours = servers.get_mut(SERVER).and_then(Item::as_table_like_mut).ok_or(Unreadable)?;
        set_command(ours, command)?;
        want_servers.get_mut(SERVER).and_then(Value::as_object_mut).ok_or(Unreadable)?.insert("command".into(), command.into());
    } else {
        let mut t = Table::new();
        let mut args = Array::new();
        args.push(MCP_ARG);
        t.insert("command", toml_edit::value(command));
        t.insert("args", toml_edit::value(args));
        if has_content {
            t.decor_mut().set_prefix("\n");
        } else {
            t.decor_mut().set_prefix("");
        }
        servers.insert(SERVER, Item::Table(t));
        want_servers.insert(SERVER.into(), json!({ "command": command, "args": [MCP_ARG] }));
    }
    toml_checked(text, restore_newlines(text, doc.to_string()), &mut want)
}

fn set_command(entry: &mut dyn TableLike, command: &str) -> Res<()> {
    let item = entry.get_mut("command").ok_or(Unreadable)?;
    let old = item.as_value_mut().ok_or(Unreadable)?;
    let decor = old.decor().clone();
    *old = command.into();
    *old.decor_mut() = decor;
    Ok(())
}

fn toml_disconnect(text: &str) -> Res<String> {
    let mut doc = parse_toml(text)?;
    let mut want = table_value(doc.as_table());
    servers_table(&mut doc)?.remove(SERVER).ok_or(Unreadable)?;
    want.get_mut("mcp_servers").and_then(Value::as_object_mut).ok_or(Unreadable)?.remove(SERVER);
    toml_checked(text, restore_newlines(text, doc.to_string()), &mut want)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_lone_surrogate_escapes_are_replaced() {
        let kept = r#"{"a":"\ud83d\ude00 \\ud83d \u0041 \n"}"#;
        assert_eq!(replace_lone_surrogates(kept), kept);
        assert_eq!(replace_lone_surrogates(r#""cut \ud83d" "\ude00x" "\ud83d\ud83d\ude00""#), r#""cut \ufffd" "\ufffdx" "\ufffd\ud83d\ude00""#);
    }

    #[test]
    fn hashes_inside_strings_are_not_comments() {
        let text = "# a\nk = \"x # y \\\" # z\"  # b\nl = '#'\nm = \"\"\"\n# trong chuỗi\n\"\"\"\n#c";
        assert_eq!(toml_comments(text), ["# a", "# b", "#c"]);
    }
}
