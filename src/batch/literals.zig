const std = @import("std");
const p = @import("program.zig");
const bfloat = @import("bfloat.zig");
const short_float = @import("short-float.zig");
const stacks = @import("stack-types.zig");
const tokens = @import("tokens.zig");
const wide_float = @import("wide-float.zig");

const Constant = enum { pi, tau, e, sqrt2, inv_sqrt2, ln2, ln10 };

pub fn constantName(token: []const u8, comptime allow_aliases: bool) ?Constant {
    return if (allow_aliases) tokens.named(Constant, token) else std.meta.stringToEnum(Constant, token);
}

pub fn isNan(token: []const u8, comptime allow_aliases: bool) bool {
    return std.mem.eql(u8, token, "nan") or (allow_aliases and
        (std.mem.eql(u8, token, "NaN") or std.mem.eql(u8, token, "NAN")));
}

pub noinline fn parse(token: []const u8, types: p.StackTypes, high: *u64, comptime allow_aliases: bool) error{Syntax}!p.Instruction {
    if (token.len > 64) return error.Syntax;
    if (std.ascii.isAlphabetic(token[0])) {
        if (isNan(token, allow_aliases)) return switch (types.precision) {
            .f64, .f32 => .{ .float = @bitCast(@as(u64, 0x7ff8000000000000)) },
            .b16 => .{ .short = 0x7e00 },
            .bf16 => .{ .short = 0x7fc0 },
            .b80 => wide(0x7fffc000000000000000, high),
            .b128 => wide(0x7fff8000000000000000000000000000, high),
            else => unreachable,
        };
        const name = constantName(token, allow_aliases) orelse return error.Syntax;
        return switch (name) {
            inline else => |fixed| constant(fixed, types.precision, high),
        };
    }
    const digits = if (token[0] == '-' or token[0] == '+') token[1..] else token;
    if (decimal(u64, digits) != null) {
        const value = std.fmt.parseInt(i64, token, 10) catch return error.Syntax;
        if (!types.containsInt(value)) return error.Syntax;
        return .{ .int = value };
    }
    if (comptime @import("options").float_stacks == .full) {
        if (types.precision.short()) |format| {
            if (hex(u16, token, 4)) |encoded| return .{ .short = encoded };
            if (!decimalFloat(token)) return error.Syntax;
            return .{ .short = short_float.parseDecimal(format, token) catch return error.Syntax };
        }
        if (types.precision.wide()) |format| {
            const bits = hex(u128, token, if (format == .b80) 20 else 32) orelse parsed: {
                if (!decimalFloat(token)) return error.Syntax;
                break :parsed wide_float.parseDecimal(format, token) catch return error.Syntax;
            };
            if (!wide_float.canonical(format, bits)) return error.Syntax;
            return wide(bits, high);
        }
    }
    if (!decimalFloat(token)) return error.Syntax;
    const value: f64 = if (types.precision == .f32)
        std.fmt.parseFloat(f32, token) catch return error.Syntax
    else
        std.fmt.parseFloat(f64, token) catch return error.Syntax;
    if (!std.math.isFinite(value)) return error.Syntax;
    return .{ .float = value };
}

fn constant(comptime name: Constant, precision: stacks.FloatPrecision, high: *u64) p.Instruction {
    const value = switch (name) {
        .pi => std.math.pi,
        .tau => std.math.tau,
        .e => std.math.e,
        .sqrt2 => std.math.sqrt2,
        .inv_sqrt2 => std.math.sqrt2 * 0.5,
        .ln2 => std.math.ln2,
        .ln10 => std.math.ln10,
    };
    return switch (precision) {
        .f64 => .{ .float = value },
        .f32 => .{ .float = @as(f32, value) },
        .b16 => .{ .short = @bitCast(@as(f16, value)) },
        .bf16 => .{ .short = comptime bfloat.fromF32(value) },
        .b80 => wide(@as(u80, @bitCast(@as(f80, value))), high),
        .b128 => wide(@bitCast(@as(f128, value)), high),
        else => unreachable,
    };
}

fn wide(bits: u128, high: *u64) p.Instruction {
    high.* = @truncate(bits >> 64);
    return .{ .wide = @truncate(bits) };
}

fn hex(comptime T: type, token: []const u8, width: usize) ?T {
    if (token.len != width + 2 or token[0] != '0' or (token[1] != 'x' and token[1] != 'X')) return null;
    for (token[2..]) |char| if (!std.ascii.isHex(char)) return null;
    return std.fmt.parseInt(T, token[2..], 16) catch null;
}

pub fn decimal(comptime T: type, digits: []const u8) ?T {
    if (digits.len == 0) return null;
    for (digits) |ch| if (ch < '0' or ch > '9') return null;
    return std.fmt.parseInt(T, digits, 10) catch null;
}

fn decimalFloat(token: []const u8) bool {
    // parseFloat checks the grammar. Exclude hex, separators, and special values.
    var has_marker = false;
    for (token) |ch| switch (ch) {
        '0'...'9', '+', '-' => {},
        '.', 'e', 'E' => has_marker = true,
        else => return false,
    };
    return has_marker;
}
