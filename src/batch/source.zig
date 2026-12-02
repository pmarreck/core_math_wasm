const std = @import("std");

pub const max_bytes = 64 * 1024;
pub const Range = struct {
    start: u16,
    end: u16,

    fn slice(self: Range, input: []const u8) []const u8 {
        return input[self.start..self.end];
    }
};

pub const Lexer = struct {
    input: []const u8,
    cursor: usize = 0,

    pub fn within(input: []const u8, range: Range) Lexer {
        return .{ .input = input[0..range.end], .cursor = range.start };
    }

    pub fn next(self: *Lexer) error{Syntax}!?[]const u8 {
        while (self.cursor < self.input.len) {
            const start = self.cursor;
            const ch = self.input[start];
            self.cursor += 1;
            switch (ch) {
                ' ', '\t', '\r', '\n' => continue,
                '(' => {
                    const close = std.mem.indexOfScalarPos(u8, self.input, self.cursor, ')') orelse return error.Syntax;
                    self.cursor = close + 1;
                },
                '"' => {
                    while (self.cursor < self.input.len) {
                        const byte = self.input[self.cursor];
                        self.cursor += 1;
                        if (byte == '"') return self.input[start..self.cursor];
                        if (byte == '\\') self.cursor += 1;
                    }
                    return error.Syntax;
                },
                ':', ';' => {
                    if (self.cursor < self.input.len and self.input[self.cursor] == ch) self.cursor += 1;
                    return self.input[start..self.cursor];
                },
                ')' => return self.input[start..self.cursor],
                else => {
                    while (self.cursor < self.input.len) : (self.cursor += 1) {
                        switch (self.input[self.cursor]) {
                            ' ', '\t', '\r', '\n', '(', ')', ':', ';', '"' => break,
                            else => {},
                        }
                    }
                    return self.input[start..self.cursor];
                },
            }
        }
        return null;
    }
};

pub const Definition = struct {
    pub const pending = std.math.maxInt(u16);

    name: Range,
    body: Range,
    instructions: u16 = pending,
    kernels: KernelUses = .{},

    fn lessThan(input: []const u8, left: Definition, right: Definition) bool {
        return std.mem.order(u8, left.name.slice(input), right.name.slice(input)) == .lt;
    }
};

pub const KernelUses = struct {
    // One-based offsets into the source for the first two different precisions.
    first: u16 = 0,
    different: u16 = 0,
};

const first_characters = 2 * 26 + 1; // ASCII letters and underscore
const other_characters = first_characters + 10 + 1; // Also digits and hyphen

// A definition with a name of three or more characters takes at least five
// bytes. Short names save two bytes for `:a;` and one byte for `:aa;`.
const short_name_savings = 2 * first_characters + first_characters * other_characters;
var definition_storage: [(max_bytes + short_name_savings) / 5]Definition = undefined;

pub const Dictionary = struct {
    entries: []Definition = &.{},

    pub fn index(after_first_colon: Lexer) error{Syntax}!Dictionary {
        var lexer = after_first_colon;
        var count: usize = 0;
        while (true) {
            const name = try lexer.next() orelse return error.Syntax;
            if (!validName(name)) return error.Syntax;
            const name_end = lexer.cursor;
            while (try lexer.next()) |token| {
                if (token.len == 1) switch (token[0]) {
                    ':' => return error.Syntax,
                    ';' => break,
                    else => {},
                };
            } else return error.Syntax;
            const body_end = lexer.cursor - 1;
            if (count == definition_storage.len) return error.Syntax;
            definition_storage[count] = .{
                .name = .{ .start = @intCast(name_end - name.len), .end = @intCast(name_end) },
                .body = .{ .start = @intCast(name_end), .end = @intCast(body_end) },
            };
            count += 1;
            while (try lexer.next()) |token| {
                if (std.mem.eql(u8, token, ":")) break;
            } else break;
        }
        const entries = definition_storage[0..count];
        std.sort.heap(Definition, entries, lexer.input, Definition.lessThan);
        for (entries[1..], entries[0 .. count - 1]) |current, previous| {
            if (std.mem.eql(u8, current.name.slice(lexer.input), previous.name.slice(lexer.input))) return error.Syntax;
        }
        return .{ .entries = entries };
    }

    pub fn find(self: Dictionary, input: []const u8, token: []const u8) ?*Definition {
        var lower: usize = 0;
        var upper: usize = self.entries.len;
        while (lower < upper) {
            const middle = lower + (upper - lower) / 2;
            const entry = &self.entries[middle];
            switch (std.mem.order(u8, entry.name.slice(input), token)) {
                .lt => lower = middle + 1,
                .eq => return entry,
                .gt => upper = middle,
            }
        }
        return null;
    }
};

fn validName(name: []const u8) bool {
    if (!std.ascii.isAlphabetic(name[0]) and name[0] != '_') return false;
    for (name[1..]) |ch| {
        if (!std.ascii.isAlphanumeric(ch) and ch != '_' and ch != '-') return false;
    }
    return true;
}
