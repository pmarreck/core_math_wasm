const std = @import("std");
const unicode = std.unicode;

pub const Mode = enum(u1) { utf8, utf16 };
pub const bom = 0xfeff;
pub const capacity = 32 * 1024;
pub const default_limits: [2]u16 = @splat(4096);

pub fn scalar(value: anytype) ?u21 {
    const code = std.math.cast(u21, value) orelse return null;
    return if (unicode.utf8ValidCodepoint(code)) code else null;
}

pub fn utf16Size(code: u21) usize {
    return if (code < 0x10000) 2 else 4;
}

pub fn writeCode(mode: Mode, code: u21, out: *[4]u8) usize {
    if (mode == .utf8) return unicode.utf8Encode(code, out) catch unreachable;
    if (code < 0x10000) {
        std.mem.writeInt(u16, out[0..2], @intCast(code), .little);
        return 2;
    }
    const offset = code - 0x10000;
    std.mem.writeInt(u16, out[0..2], 0xd800 | @as(u16, @intCast(offset >> 10)), .little);
    std.mem.writeInt(u16, out[2..4], 0xdc00 | @as(u16, @intCast(offset & 0x3ff)), .little);
    return 4;
}

pub const ReadError = error{ Underflow, Length, Byte, Scalar };
pub const Read = struct { start: usize, bytes: []const u8 };

/// Decode a stack string without mutating the stack. UTF-16 stack entries are
/// Unicode scalars, with a length in encoded bytes rather than cells.
pub fn read(comptime Int: type, stack: []const Int, mode: Mode, target: Mode, out: []u8) ReadError!Read {
    if (stack.len == 0) return error.Underflow;
    const length = std.math.cast(usize, stack[stack.len - 1]) orelse
        return if (stack[stack.len - 1] < 0) error.Length else error.Underflow;
    var end = stack.len - 1;
    if (mode == .utf8) {
        if (length > end) return error.Underflow;
        const start = end - length;
        for (out[0..length], 0..) |*byte, i| {
            byte.* = std.math.cast(u8, stack[end - 1 - i]) orelse return error.Byte;
        }
        return .{ .start = start, .bytes = out[0..length] };
    }
    if (length % 2 != 0) return error.Length;
    var remaining = length;
    var written: usize = 0;
    while (remaining != 0) {
        if (end == 0) return error.Underflow;
        end -= 1;
        const code = scalar(stack[end]) orelse return error.Scalar;
        const width = utf16Size(code);
        if (width > remaining) return error.Length;
        remaining -= width;
        var unit: [4]u8 = undefined;
        const len = writeCode(target, code, &unit);
        @memcpy(out[written..][0..len], unit[0..len]);
        written += len;
    }
    return .{ .start = end, .bytes = out[0..written] };
}
