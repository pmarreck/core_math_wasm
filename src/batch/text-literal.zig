const std = @import("std");
const unicode = std.unicode;

const text = @import("text-stack.zig");
const p = @import("program.zig");

pub const Error = error{ InvalidString, StringLimit };
pub const Encoded = struct { cells: []const u32, byte_count: u32 };

pub noinline fn append(program: *p.Program, auto_bom: bool, token: []const u8) p.Status {
    var scratch: [p.max_stack - 1]u32 = undefined;
    const string = encode(program.types.text_mode, auto_bom, token, &scratch) catch |err| return status(err);
    const cells = string.cells;
    const count = program.count;
    if (cells.len >= p.max_instructions - count) return .instruction_limit;
    const dest = program.instructions[count..][0 .. cells.len + 1];
    for (dest[0..cells.len], 0..) |*instruction, i| instruction.* = .{ .int = cells[cells.len - 1 - i] };
    dest[cells.len] = .{ .int = string.byte_count };
    program.count += @intCast(dest.len);
    return .ok;
}

pub fn status(err: Error) p.Status {
    return switch (err) {
        error.InvalidString => .invalid_string,
        error.StringLimit => .string_limit,
    };
}

/// Escape decoding and stack layout happen once at compile time.
pub fn encode(mode: text.Mode, auto_bom: bool, literal: []const u8, out: []u32) Error!Encoded {
    var input = literal[1 .. literal.len - 1];
    var count: usize = 0;
    var bytes: u32 = 0;
    if (mode == .utf16 and auto_bom) {
        out[0] = text.bom;
        count = 1;
        bytes = 2;
    }
    while (input.len != 0) {
        const scalar = try nextScalar(&input);
        if (!unicode.utf8ValidCodepoint(scalar)) return error.InvalidString;
        if (mode == .utf16) {
            if (count == out.len) return error.StringLimit;
            out[count] = scalar;
            count += 1;
            bytes += @intCast(text.utf16Size(scalar));
        } else {
            var utf8: [4]u8 = undefined;
            const len = text.writeCode(.utf8, scalar, &utf8);
            if (len > out.len - count) return error.StringLimit;
            for (out[count..][0..len], utf8[0..len]) |*cell, byte| cell.* = byte;
            count += len;
            bytes += @intCast(len);
        }
    }
    return .{ .cells = out[0..count], .byte_count = bytes };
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
