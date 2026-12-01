const std = @import("std");

pub const Format = enum { b80, b128 };

pub fn canonical(format: Format, bits: u128) bool {
    if (format == .b128) return true;
    if (bits >> 80 != 0) return false;
    // The explicit integer bit is set for normals, infinities, and NaNs.
    // Reject x87 pseudo-denormals and unsupported encodings.
    return (((bits >> 64) & 0x7fff) != 0) == (((bits >> 63) & 1) != 0);
}

pub fn parseDecimal(format: Format, token: []const u8) error{InvalidCharacter}!u128 {
    // Zig's fast path uses widened floating operations that lose precision
    // on Wasm. Appending decimal zeros preserves the value and sends every
    // nonzero token through the standard library's digit-based conversion.
    const exponent = std.mem.indexOfAny(u8, token, "eE") orelse token.len;
    const mantissa = token[0..exponent];
    if (std.mem.indexOfAny(u8, mantissa, "0123456789") == null) return error.InvalidCharacter;
    var padded: [105]u8 = undefined;
    @memcpy(padded[0..mantissa.len], mantissa);
    var length = mantissa.len;
    if (std.mem.indexOfScalar(u8, mantissa, '.') == null) {
        padded[length] = '.';
        length += 1;
    }
    @memset(padded[length..][0..40], '0');
    length += 40;
    @memcpy(padded[length..][0 .. token.len - exponent], token[exponent..]);
    length += token.len - exponent;
    return switch (format) {
        .b80 => parse(f80, padded[0..length]),
        .b128 => parse(f128, padded[0..length]),
    };
}

fn parse(comptime Float: type, token: []const u8) error{InvalidCharacter}!u128 {
    const number = try std.fmt.parseFloat(Float, token);
    if (!std.math.isFinite(number)) return error.InvalidCharacter;
    return @as(@Int(.unsigned, @bitSizeOf(Float)), @bitCast(number));
}

pub inline fn combine(low: u64, high: u64) u128 {
    return (@as(u128, high) << 64) | low;
}
