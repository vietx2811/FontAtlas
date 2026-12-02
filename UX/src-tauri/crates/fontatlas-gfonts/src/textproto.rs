//! Bộ đọc text-proto tối thiểu cho METADATA.pb của google/fonts (không cần crate protobuf).

#[derive(Debug, Clone, PartialEq)]
pub enum Val {
    Str(String),
    /// Số, enum hoặc true/false chưa ép kiểu.
    Scalar(String),
    Msg(Msg),
}

#[derive(Debug, Clone, PartialEq, Default)]
pub struct Msg(pub Vec<(String, Val)>);

impl Msg {
    pub fn all<'a>(&'a self, key: &'a str) -> impl Iterator<Item = &'a Val> {
        self.0.iter().filter(move |(k, _)| k == key).map(|(_, v)| v)
    }
    pub fn str(&self, key: &str) -> Option<&str> {
        self.0.iter().filter(|(k, _)| k == key).find_map(|(_, v)| match v {
            Val::Str(s) | Val::Scalar(s) => Some(s.as_str()),
            Val::Msg(_) => None,
        })
    }
    pub fn num(&self, key: &str) -> Option<f64> {
        self.str(key)?.parse().ok()
    }
    pub fn msgs<'a>(&'a self, key: &'a str) -> impl Iterator<Item = &'a Msg> {
        self.all(key).filter_map(|v| if let Val::Msg(m) = v { Some(m) } else { None })
    }
    pub fn strs<'a>(&'a self, key: &'a str) -> impl Iterator<Item = &'a str> {
        self.all(key).filter_map(|v| match v {
            Val::Str(s) | Val::Scalar(s) => Some(s.as_str()),
            Val::Msg(_) => None,
        })
    }
}

#[derive(Debug, PartialEq)]
pub struct ParseError(pub String);

const MAX_DEPTH: usize = 16;

pub fn parse(text: &str) -> Result<Msg, ParseError> {
    let mut p = P { b: text.as_bytes(), i: 0 };
    let m = p.message(0, false)?;
    Ok(m)
}

struct P<'a> {
    b: &'a [u8],
    i: usize,
}

impl P<'_> {
    fn err<T>(&self, what: &str) -> Result<T, ParseError> {
        Err(ParseError(format!("{what} at byte {}", self.i)))
    }
    fn ws(&mut self) {
        while let Some(&c) = self.b.get(self.i) {
            if c == b'#' {
                while self.b.get(self.i).is_some_and(|&c| c != b'\n') {
                    self.i += 1;
                }
            } else if c.is_ascii_whitespace() {
                self.i += 1;
            } else {
                break;
            }
        }
    }
    fn peek(&mut self) -> Option<u8> {
        self.ws();
        self.b.get(self.i).copied()
    }
    fn message(&mut self, depth: usize, nested: bool) -> Result<Msg, ParseError> {
        if depth > MAX_DEPTH {
            return self.err("nesting too deep");
        }
        let mut out = Vec::new();
        loop {
            match self.peek() {
                None if nested => return self.err("unterminated message"),
                None => return Ok(Msg(out)),
                Some(b'}') | Some(b'>') => {
                    if !nested {
                        return self.err("unexpected close");
                    }
                    self.i += 1;
                    return Ok(Msg(out));
                }
                Some(b';') | Some(b',') => self.i += 1,
                Some(_) => {
                    let name = self.ident()?;
                    let colon = self.peek() == Some(b':');
                    if colon {
                        self.i += 1;
                    }
                    match self.peek() {
                        Some(b'{') | Some(b'<') => {
                            self.i += 1;
                            out.push((name, Val::Msg(self.message(depth + 1, true)?)));
                        }
                        Some(b'[') if colon => {
                            self.i += 1;
                            loop {
                                match self.peek() {
                                    Some(b']') => {
                                        self.i += 1;
                                        break;
                                    }
                                    Some(b',') => self.i += 1,
                                    Some(b'{') | Some(b'<') => {
                                        self.i += 1;
                                        out.push((name.clone(), Val::Msg(self.message(depth + 1, true)?)));
                                    }
                                    Some(_) => out.push((name.clone(), self.value()?)),
                                    None => return self.err("unterminated list"),
                                }
                            }
                        }
                        Some(_) if colon => out.push((name, self.value()?)),
                        _ => return self.err("expected value"),
                    }
                }
            }
        }
    }
    fn ident(&mut self) -> Result<String, ParseError> {
        let s = self.i;
        while self.b.get(self.i).is_some_and(|c| c.is_ascii_alphanumeric() || *c == b'_' || *c == b'.') {
            self.i += 1;
        }
        if s == self.i {
            return self.err("expected field name");
        }
        Ok(String::from_utf8_lossy(&self.b[s..self.i]).into_owned())
    }
    fn value(&mut self) -> Result<Val, ParseError> {
        match self.peek() {
            Some(b'"') | Some(b'\'') => {
                let mut bytes = Vec::new();
                // chuỗi kề nhau được nối: "a" "b"
                while let Some(q @ (b'"' | b'\'')) = self.peek() {
                    self.i += 1;
                    loop {
                        match self.b.get(self.i).copied() {
                            None => return self.err("unterminated string"),
                            Some(c) if c == q => {
                                self.i += 1;
                                break;
                            }
                            Some(b'\\') => {
                                self.i += 1;
                                let e = self.b.get(self.i).copied();
                                self.i += 1;
                                match e {
                                    Some(b'n') => bytes.push(b'\n'),
                                    Some(b't') => bytes.push(b'\t'),
                                    Some(b'r') => bytes.push(b'\r'),
                                    Some(b'x') | Some(b'X') => {
                                        let mut v = 0u32;
                                        let mut n = 0;
                                        while n < 2 && self.b.get(self.i).is_some_and(|c| c.is_ascii_hexdigit()) {
                                            v = v * 16 + (self.b[self.i] as char).to_digit(16).unwrap_or(0);
                                            self.i += 1;
                                            n += 1;
                                        }
                                        bytes.push(v as u8);
                                    }
                                    Some(c @ b'0'..=b'7') => {
                                        let mut v = (c - b'0') as u32;
                                        let mut n = 1;
                                        while n < 3 && self.b.get(self.i).is_some_and(|c| (b'0'..=b'7').contains(c)) {
                                            v = v * 8 + (self.b[self.i] - b'0') as u32;
                                            self.i += 1;
                                            n += 1;
                                        }
                                        bytes.push(v as u8);
                                    }
                                    Some(c) => bytes.push(c),
                                    None => return self.err("unterminated escape"),
                                }
                            }
                            Some(c) => {
                                bytes.push(c);
                                self.i += 1;
                            }
                        }
                    }
                }
                Ok(Val::Str(String::from_utf8_lossy(&bytes).into_owned()))
            }
            Some(_) => {
                let s = self.i;
                while self.b.get(self.i).is_some_and(|c| c.is_ascii_alphanumeric() || b"_+-.".contains(c)) {
                    self.i += 1;
                }
                if s == self.i {
                    return self.err("expected scalar");
                }
                Ok(Val::Scalar(String::from_utf8_lossy(&self.b[s..self.i]).into_owned()))
            }
            None => self.err("expected value"),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_scalars_nested_messages_comments_and_joined_strings() {
        let m = parse("name: \"A\" \"B\" # c\nweight: 400\nfonts { style: 'it\\x41' }\nfonts <\n style: \"n\"\n>\nsubsets: \"x\"\nsubsets: \"y\"\n").unwrap();
        assert_eq!(m.str("name"), Some("AB"));
        assert_eq!(m.num("weight"), Some(400.0));
        let styles: Vec<_> = m.msgs("fonts").filter_map(|f| f.str("style")).collect();
        assert_eq!(styles, ["itA", "n"]);
        assert_eq!(m.strs("subsets").collect::<Vec<_>>(), ["x", "y"]);
    }

    #[test]
    fn rejects_malformed_input_without_panicking() {
        for bad in ["name", "name: ", "fonts {", "}", "a: \"x", "a { b { c { d { e { f { g { h { i { j { k { l { m { n { o { p { q { } } } } } } } } } } } } } } } } }"] {
            assert!(parse(bad).is_err(), "{bad}");
        }
    }
}
