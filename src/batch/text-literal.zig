const std = @import("std");
const unicode = std.unicode;

pub const Mode = enum { utf8, utf16 };
pub const Error = error{ InvalidString, StringLimit };

/// Decode source UTF-8 and escapes to Unicode scalar values, then emit the
/// chosen encoding. UTF-16 uses little-endian code units and has no BOM.
pub fn encode(mode: Mode, literal: []const u8, out: []u8) Error![]const u8 {
    var input = literal[1 .. literal.len - 1];
    var written: usize = 0;
    while (input.len != 0) {
        const scalar = try nextScalar(&input);
        if (!unicode.utf8ValidCodepoint(scalar)) return error.InvalidString;
        var bytes: [4]u8 = undefined;
        const count: usize = switch (mode) {
            .utf8 => unicode.utf8Encode(scalar, &bytes) catch unreachable,
            .utf16 => encodeUtf16(scalar, &bytes),
        };
        if (count > out.len - written) return error.StringLimit;
        @memcpy(out[written..][0..count], bytes[0..count]);
        written += count;
    }
    return out[0..written];
}

fn nextScalar(input: *[]const u8) Error!u21 {
    if (input.*[0] != '\\') {
        const width = unicode.utf8ByteSequenceLength(input.*[0]) catch return error.InvalidString;
        if (input.len < width) return error.InvalidString;
        const scalar = unicode.utf8Decode(input.*[0..width]) catch return error.InvalidString;
        input.* = input.*[width..];
        return scalar;
    }
    if (input.len < 2) return error.InvalidString;
    const escape = input.*[1];
    input.* = input.*[2..];
    return switch (escape) {
        '\\', '"', '\'', '/' => escape,
        '0' => 0,
        'a' => 7,
        'b' => 8,
        't' => '\t',
        'n' => '\n',
        'v' => 11,
        'f' => 12,
        'r' => '\r',
        'x' => hex(input, 2),
        'u' => unicodeEscape(input),
        'U' => hex(input, 8),
        else => error.InvalidString,
    };
}

fn hex(input: *[]const u8, width: usize) Error!u21 {
    if (input.len < width) return error.InvalidString;
    var value: u21 = 0;
    for (input.*[0..width]) |byte| {
        const digit = std.fmt.charToDigit(byte, 16) catch return error.InvalidString;
        if (value > 0x10ffff >> 4) return error.InvalidString;
        value = value * 16 + digit;
    }
    if (value > 0x10ffff) return error.InvalidString;
    input.* = input.*[width..];
    return value;
}

fn unicodeEscape(input: *[]const u8) Error!u21 {
    if (input.len != 0 and input.*[0] == '{') {
        input.* = input.*[1..];
        const closing = std.mem.indexOfScalar(u8, input.*[0..@min(input.len, 7)], '}') orelse return error.InvalidString;
        if (closing == 0) return error.InvalidString;
        const value = try hex(input, closing);
        input.* = input.*[1..];
        return value;
    }
    const first: u16 = @intCast(try hex(input, 4));
    if (!unicode.utf16IsHighSurrogate(first)) return first;
    if (!std.mem.startsWith(u8, input.*, "\\u")) return error.InvalidString;
    input.* = input.*[2..];
    const second: u16 = @intCast(try hex(input, 4));
    return unicode.utf16DecodeSurrogatePair(&.{ first, second }) catch error.InvalidString;
}

fn encodeUtf16(scalar: u21, out: *[4]u8) usize {
    if (scalar < 0x10000) {
        std.mem.writeInt(u16, out[0..2], @intCast(scalar), .little);
        return 2;
    }
    const offset = scalar - 0x10000;
    std.mem.writeInt(u16, out[0..2], 0xd800 | @as(u16, @intCast(offset >> 10)), .little);
    std.mem.writeInt(u16, out[2..4], 0xdc00 | @as(u16, @intCast(offset & 0x3ff)), .little);
    return 4;
}
