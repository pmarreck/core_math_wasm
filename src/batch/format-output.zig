const std = @import("std");
const p = @import("program.zig");
const text = @import("text-stack.zig");
const byte_output = @import("byte-output.zig");
const short_float = @import("short-float.zig");
const number = @import("format-number.zig");
const Status = p.Status;

const limit = 256;
const Sink = struct {
    output: *byte_output.Output,
    work: *u32,
    results: usize,

    fn write(self: Sink, utf8: []const u8) Status {
        if (utf8.len == 0) return .ok;
        if (self.output.mode == .utf8) return self.output.append(utf8, self.work, self.results);
        const view = std.unicode.Utf8View.init(utf8) catch return .invalid_string;
        var iterator = view.iterator();
        var buffer: [256]u8 = undefined;
        var used: usize = 0;
        while (iterator.nextCodepoint()) |code| {
            if (used > buffer.len - 4) {
                const status = self.output.append(buffer[0..used], self.work, self.results);
                if (status != .ok) return status;
                used = 0;
            }
            var encoded: [4]u8 = undefined;
            const n = text.writeCode(.utf16, code, &encoded);
            @memcpy(buffer[used..][0..n], encoded[0..n]);
            used += n;
        }
        return self.output.append(buffer[0..used], self.work, self.results);
    }

    fn fill(self: Sink, byte: u8, count: usize) Status {
        var buffer: [limit]u8 = undefined;
        @memset(buffer[0..count], byte);
        return self.write(buffer[0..count]);
    }

    fn field(self: Sink, spec: Spec, prefix: []const u8, value: []const u8, zeros: usize, width: usize, width_zero: bool) Status {
        const padding = spec.width -| (prefix.len + width + zeros);
        const zero_pad = width_zero and spec.zero and !spec.left;
        if (!spec.left and !zero_pad) {
            const status = self.fill(' ', padding);
            if (status != .ok) return status;
        }
        const prefix_status = self.write(prefix);
        if (prefix_status != .ok) return prefix_status;
        const zeroes = self.fill('0', zeros + if (zero_pad) padding else 0);
        if (zeroes != .ok) return zeroes;
        const content = self.write(value);
        if (content != .ok) return content;
        return if (spec.left) self.fill(' ', padding) else .ok;
    }
};

const Spec = struct {
    left: bool = false,
    plus: bool = false,
    space: bool = false,
    alternate: bool = false,
    zero: bool = false,
    width: usize = 0,
    precision: ?usize = null,
    conversion: u8 = 0,
};

pub noinline fn run(
    comptime Int: type,
    comptime Float: type,
    output: *byte_output.Output,
    requested: text.Mode,
    stack: []const Int,
    depth: *usize,
    floats: []const Float,
    short_format: short_float.Format,
    work: *u32,
    results: usize,
) Status {
    if (output.mode != requested) return .text_mode;
    var format_buffer: [byte_output.max_string_bytes]u8 = undefined;
    const format = text.read(Int, stack[0..depth.*], requested, .utf8, &format_buffer) catch |err| return byte_output.readStatus(err);
    if (!std.unicode.utf8ValidateSlice(format.bytes)) return .invalid_string;
    if (format.bytes.len > work.*) return .work_limit;
    work.* -= @intCast(format.bytes.len);
    const sink: Sink = .{ .output = output, .work = work, .results = results };
    var integers = format.start;
    var floating = floats.len;
    var remaining = format.bytes;
    while (remaining.len != 0) {
        const end = std.mem.indexOfScalar(u8, remaining, '%') orelse remaining.len;
        const plain = sink.write(remaining[0..end]);
        if (plain != .ok) return plain;
        if (end == remaining.len) break;
        remaining = remaining[end + 1 ..];
        if (remaining.len != 0 and remaining[0] == '%') {
            const status = sink.write("%");
            if (status != .ok) return status;
            remaining = remaining[1..];
            continue;
        }
        const spec = parse(&remaining, Int, stack, &integers) catch |err| return switch (err) {
            error.Format => .format_syntax,
            error.Limit => .format_limit,
            error.Underflow => .underflow,
        };
        const status = switch (spec.conversion) {
            'd', 'i', 'u', 'o', 'x', 'X', 'c' => blk: {
                if (integers == 0) return .underflow;
                integers -= 1;
                break :blk if (spec.conversion == 'c') character(sink, spec, stack[integers]) else integer(sink, spec, stack[integers]);
            },
            's' => blk: {
                var string_buffer: [byte_output.max_string_bytes]u8 = undefined;
                const arg = text.read(Int, stack[0..integers], requested, .utf8, &string_buffer) catch |err| return byte_output.readStatus(err);
                if (arg.bytes.len > work.*) return .work_limit;
                work.* -= @intCast(arg.bytes.len);
                integers = arg.start;
                break :blk string(sink, spec, arg.bytes);
            },
            'f', 'F', 'e', 'E', 'g', 'G', 'a', 'A' => blk: {
                if (floating == 0) return .underflow;
                floating -= 1;
                const arg = if (Float == u16) short_float.toFloat(short_format, floats[floating]) else floats[floating];
                break :blk float(sink, spec, arg);
            },
            else => .format_syntax,
        };
        if (status != .ok) return status;
    }
    depth.* = format.start;
    return .ok;
}

fn parse(input: *[]const u8, comptime Int: type, stack: []const Int, integers: *usize) error{ Format, Limit, Underflow }!Spec {
    var spec: Spec = .{};
    while (input.len != 0) {
        switch (input.*[0]) {
            '-' => spec.left = true,
            '+' => spec.plus = true,
            ' ' => spec.space = true,
            '#' => spec.alternate = true,
            '0' => spec.zero = true,
            else => break,
        }
        input.* = input.*[1..];
    }
    if (input.len != 0 and input.*[0] == '*') {
        const width = try argument(input, stack, integers);
        spec.left = spec.left or width < 0;
        spec.width = @intCast(@abs(width));
    } else spec.width = try digits(input);

    if (input.len != 0 and input.*[0] == '.') {
        input.* = input.*[1..];
        if (input.len != 0 and input.*[0] == '*') {
            const precision = try argument(input, stack, integers);
            if (precision >= 0) spec.precision = @intCast(precision);
        } else spec.precision = try digits(input);
    }
    if (input.len == 0) return error.Format;
    spec.conversion = input.*[0];
    input.* = input.*[1..];
    return spec;
}

fn argument(input: *[]const u8, stack: anytype, integers: *usize) error{ Limit, Underflow }!i64 {
    if (integers.* == 0) return error.Underflow;
    integers.* -= 1;
    const value: i64 = stack[integers.*];
    if (@abs(value) > limit) return error.Limit;
    input.* = input.*[1..];
    return value;
}

fn digits(input: *[]const u8) error{Limit}!usize {
    var value: usize = 0;
    while (input.len != 0 and std.ascii.isDigit(input.*[0])) {
        value = value * 10 + (input.*[0] - '0');
        if (value > limit) return error.Limit;
        input.* = input.*[1..];
    }
    return value;
}

fn integer(sink: Sink, spec: Spec, value: anytype) Status {
    const Unsigned = @Int(.unsigned, @bitSizeOf(@TypeOf(value)));
    const signed = spec.conversion == 'd' or spec.conversion == 'i';
    const negative = signed and value < 0;
    var magnitude: Unsigned = if (signed) @abs(value) else @bitCast(value);
    const base: Unsigned = switch (spec.conversion) {
        'x', 'X' => 16,
        'o' => 8,
        else => 10,
    };
    const alphabet = if (spec.conversion == 'X') "0123456789ABCDEF" else "0123456789abcdef";
    var digits_buffer: [24]u8 = undefined;
    var start = digits_buffer.len;
    const nonzero = magnitude != 0;
    if (nonzero or spec.precision != 0) {
        while (true) {
            start -= 1;
            digits_buffer[start] = alphabet[@intCast(magnitude % base)];
            magnitude /= base;
            if (magnitude == 0) break;
        }
    }
    const content = digits_buffer[start..];
    const prefix = if (signed)
        sign(spec, negative)
    else if (spec.alternate and base == 16 and nonzero)
        (if (spec.conversion == 'X') "0X" else "0x")
    else
        "";
    var zeros = (spec.precision orelse 0) -| content.len;
    if (spec.alternate and base == 8 and (nonzero or content.len == 0)) zeros = @max(1, zeros);
    return sink.field(spec, prefix, content, zeros, content.len, spec.precision == null);
}

fn sign(spec: Spec, negative: bool) []const u8 {
    return if (negative) "-" else if (spec.plus) "+" else if (spec.space) " " else "";
}

fn character(sink: Sink, spec: Spec, value: anytype) Status {
    const code = text.scalar(value) orelse return .invalid_string;
    var utf8: [4]u8 = undefined;
    const len = text.writeCode(.utf8, code, &utf8);
    return sink.field(spec, "", utf8[0..len], 0, 1, false);
}

fn string(sink: Sink, spec: Spec, bytes: []const u8) Status {
    const view = std.unicode.Utf8View.init(bytes) catch return .invalid_string;
    const max = spec.precision orelse bytes.len;
    var iterator = view.iterator();
    var count: usize = 0;
    var len: usize = 0;
    while (count < max) : (count += 1) {
        len += (iterator.nextCodepointSlice() orelse break).len;
    }
    return sink.field(spec, "", bytes[0..len], 0, count, false);
}

fn float(sink: Sink, spec: Spec, value: anytype) Status {
    var scratch: [5376]u8 = undefined;
    const rendered = number.render(@abs(value), spec.conversion, spec.precision, spec.alternate, &scratch) catch return .format_limit;
    const prefix = sign(spec, std.math.signbit(value));
    if (rendered.len >= 2 and rendered[0] == '0' and (rendered[1] == 'x' or rendered[1] == 'X')) {
        var hex_prefix: [3]u8 = undefined;
        @memcpy(hex_prefix[0..prefix.len], prefix);
        @memcpy(hex_prefix[prefix.len..][0..2], rendered[0..2]);
        return sink.field(spec, hex_prefix[0 .. prefix.len + 2], rendered[2..], 0, rendered.len - 2, true);
    }
    return sink.field(spec, prefix, rendered, 0, rendered.len, std.math.isFinite(value));
}
