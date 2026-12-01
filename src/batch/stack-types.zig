const std = @import("std");
const text = @import("source.zig");
const tokens = @import("tokens.zig");

pub const Kind = enum(u8) { int = 1, float = 2, u32 = 3, f32 = 4 };
pub const Value = union(enum) { int: i64, float: f64 };

const Named = enum { i64, u32, f64, f32 };
pub const directive = "stacktypes";

pub const Types = packed struct(u8) {
    unsigned_int: bool = false,
    single_float: bool = false,
    reserved: u6 = 0,

    pub fn intKind(self: Types) Kind {
        return if (self.unsigned_int) .u32 else .int;
    }

    pub fn floatKind(self: Types) Kind {
        return if (self.single_float) .f32 else .float;
    }

    pub fn allows(self: Types, kind: Kind) bool {
        return kind == self.intKind() or kind == self.floatKind();
    }

    pub fn trueValue(self: Types) i64 {
        return if (self.unsigned_int) std.math.maxInt(u32) else -1;
    }

    pub fn containsInt(self: Types, value: i64) bool {
        return !self.unsigned_int or std.math.cast(u32, value) != null;
    }

    pub fn containsFloat(self: Types, value: f64) bool {
        return std.math.isFinite(value) and
            (!self.single_float or @as(f64, @as(f32, @floatCast(value))) == value);
    }
};

pub fn reserved(name: []const u8) bool {
    return tokens.matches(name, directive) or tokens.named(Named, name) != null;
}

pub fn read(lexer: *text.Lexer) error{Syntax}!?Types {
    var probe = lexer.*;
    const first = try probe.next() orelse return null;
    var kind = tokens.named(Named, first) orelse return null;
    var types: Types = .{};
    var seen_int = false;
    var seen_float = false;
    while (true) {
        switch (kind) {
            .i64, .u32 => {
                if (seen_int) return error.Syntax;
                seen_int = true;
                types.unsigned_int = kind == .u32;
            },
            .f64, .f32 => {
                if (seen_float) return error.Syntax;
                seen_float = true;
                types.single_float = kind == .f32;
            },
        }
        const next = try probe.next() orelse return error.Syntax;
        if (tokens.matches(next, directive)) {
            lexer.* = probe;
            return types;
        }
        kind = tokens.named(Named, next) orelse return error.Syntax;
    }
}
