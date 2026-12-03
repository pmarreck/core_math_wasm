const std = @import("std");
const text = @import("source.zig");
const tokens = @import("tokens.zig");
const short_float = @import("short-float.zig");
const wide_float = @import("wide-float.zig");
const text_stack = @import("text-stack.zig");
pub const CRounding = @import("../wasm/rounding-mode.zig").Direction;

pub const Kind = enum(u8) { int = 1, float = 2, u32 = 3, f32 = 4, b16 = 5, bf16 = 6, b80 = 7, b128 = 8, i32 = 9 };
pub const Value = union(enum) { int: i64, float: f64, short: u16, wide: u64 };

pub const FloatPrecision = enum(u3) {
    f64,
    f32,
    b16,
    bf16,
    b80,
    b128,
    _,

    pub fn short(self: FloatPrecision) ?short_float.Format {
        return switch (self) {
            .b16 => .b16,
            .bf16 => .bf16,
            else => null,
        };
    }

    pub fn wide(self: FloatPrecision) ?wide_float.Format {
        return switch (self) {
            .b80 => .b80,
            .b128 => .b128,
            else => null,
        };
    }
};

const Named = enum { i64, u32, i32, f64, f32, b16, bf16, b80, b128 };
pub const directive = "stacktypes";

pub const Types = packed struct(u16) {
    unsigned_int: bool = false,
    precision: FloatPrecision = .f64,
    c_rounding: CRounding = .nearest_even,
    text_mode: text_stack.Mode = .utf8,
    custom_limits: bool = false,
    signed32: bool = false,
    reserved_bits: u7 = 0,

    pub fn intKind(self: Types) Kind {
        return if (self.signed32) .i32 else if (self.unsigned_int) .u32 else .int;
    }

    pub fn floatKind(self: Types) Kind {
        return switch (self.precision) {
            .f64 => .float,
            .f32 => .f32,
            .b16 => .b16,
            .bf16 => .bf16,
            .b80 => .b80,
            .b128 => .b128,
            else => unreachable,
        };
    }

    pub fn allows(self: Types, kind: Kind) bool {
        return kind == self.intKind() or kind == self.floatKind();
    }

    pub fn trueValue(self: Types) i64 {
        return if (self.unsigned_int) std.math.maxInt(u32) else -1;
    }

    pub fn containsInt(self: Types, value: i64) bool {
        return switch (self.intKind()) {
            .u32 => std.math.cast(u32, value) != null,
            .i32 => std.math.cast(i32, value) != null,
            else => true,
        };
    }

    pub fn containsFloat(self: Types, value: f64) bool {
        const canonical_nan = @as(u64, @bitCast(value)) == 0x7ff8000000000000;
        if (self.precision == .f64) return std.math.isFinite(value) or canonical_nan;
        return self.precision == .f32 and (canonical_nan or
            (std.math.isFinite(value) and @as(f64, @as(f32, @floatCast(value))) == value));
    }

    pub fn valid(self: Types) bool {
        return self.reserved_bits == 0 and !(self.signed32 and self.unsigned_int) and
            @backingInt(self.precision) <= @backingInt(FloatPrecision.b128) and
            (self.precision == .f32 or self.c_rounding == .nearest_even);
    }

    pub fn supported(self: Types) bool {
        return switch (@import("options").float_stacks) {
            .full => true,
            .standard => self.precision == .f64 or self.precision == .f32,
            .f64 => self.precision == .f64,
        };
    }
};

pub fn reserved(name: []const u8) bool {
    return tokens.matches(name, directive) or tokens.named(Named, name) != null;
}

pub const Selection = struct {
    types: Types = .{},
    explicit_float: bool = false,
};

pub fn read(lexer: *text.Lexer) error{Syntax}!?Selection {
    var probe = lexer.*;
    const first = try probe.next() orelse return null;
    var kind = tokens.named(Named, first) orelse return null;
    var types: Types = .{};
    var seen_int = false;
    var seen_float = false;
    while (true) {
        switch (kind) {
            .i64, .u32, .i32 => {
                if (seen_int) return error.Syntax;
                seen_int = true;
                types.unsigned_int = kind == .u32;
                types.signed32 = kind == .i32;
            },
            .f64, .f32, .b16, .bf16, .b80, .b128 => {
                if (seen_float) return error.Syntax;
                seen_float = true;
                types.precision = switch (kind) {
                    .f64 => .f64,
                    .f32 => .f32,
                    .b16 => .b16,
                    .bf16 => .bf16,
                    .b80 => .b80,
                    .b128 => .b128,
                    else => unreachable,
                };
            },
        }
        const next = try probe.next() orelse return error.Syntax;
        if (tokens.matches(next, directive)) {
            lexer.* = probe;
            return .{ .types = types, .explicit_float = seen_float };
        }
        kind = tokens.named(Named, next) orelse return error.Syntax;
    }
}
