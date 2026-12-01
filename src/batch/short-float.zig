const std = @import("std");
const bfloat = @import("bfloat.zig");

pub const Format = enum { b16, bf16 };

pub inline fn toFloat(format: Format, bits: u16) f64 {
    return switch (format) {
        .b16 => @as(f16, @bitCast(bits)),
        .bf16 => bfloat.toFloat(bits),
    };
}

pub inline fn fromFloat(format: Format, value: f64) u16 {
    return switch (format) {
        .b16 => @bitCast(@as(f16, @floatCast(value))),
        .bf16 => bfloat.fromFloat(value),
    };
}

pub inline fn fromInt(format: Format, value: anytype) u16 {
    return switch (format) {
        .b16 => @bitCast(@as(f16, @floatFromInt(value))),
        .bf16 => bfloat.fromInt(value),
    };
}

pub fn parseDecimal(format: Format, token: []const u8) error{InvalidCharacter}!u16 {
    const bits: u16 = switch (format) {
        .b16 => @bitCast(try std.fmt.parseFloat(f16, token)),
        .bf16 => try bfloat.parseFloat(token),
    };
    const exponent_mask: u16 = if (format == .b16) 0x7c00 else 0x7f80;
    if (bits & exponent_mask == exponent_mask) return error.InvalidCharacter;
    return bits;
}
