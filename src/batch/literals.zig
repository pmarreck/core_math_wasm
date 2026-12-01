const std = @import("std");
const p = @import("program.zig");
const short_float = @import("short-float.zig");
const wide_float = @import("wide-float.zig");

pub noinline fn parse(token: []const u8, types: p.StackTypes, high: *u64) error{Syntax}!p.Instruction {
    if (token.len > 64) return error.Syntax;
    const digits = if (token[0] == '-' or token[0] == '+') token[1..] else token;
    if (decimal(u64, digits) != null) {
        const value = std.fmt.parseInt(i64, token, 10) catch return error.Syntax;
        if (!types.containsInt(value)) return error.Syntax;
        return .{ .int = value };
    }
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
        high.* = @truncate(bits >> 64);
        return .{ .wide = @truncate(bits) };
    }
    if (!decimalFloat(token)) return error.Syntax;
    const value: f64 = if (types.precision == .f32)
        std.fmt.parseFloat(f32, token) catch return error.Syntax
    else
        std.fmt.parseFloat(f64, token) catch return error.Syntax;
    if (!std.math.isFinite(value)) return error.Syntax;
    return .{ .float = value };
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
