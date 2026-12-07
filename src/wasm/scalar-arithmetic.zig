const std = @import("std");
const short = @import("../batch/short-float.zig");
const wide = @import("../batch/wide-float.zig");
const wide_arithmetic = @import("../batch/wide-arithmetic.zig");

const Operation = enum { add, sub, mul, div };
const Kind = enum {
    f32,
    f64,
    i32,
    u32,
    i64,
    u64,
    b16,
    bf16,
    b80,
    b128,

    fn nativeType(comptime self: Kind) type {
        return switch (self) {
            .f32 => f32,
            .f64 => f64,
            .i32 => i32,
            .u32 => u32,
            .i64 => i64,
            .u64 => u64,
            else => unreachable,
        };
    }
};

const kinds = std.enums.values(Kind);
const operations = std.enums.values(Operation);

fn symbol(comptime kind: Kind, comptime op: Operation) []const u8 {
    return "cm_" ++ @tagName(op) ++ "_" ++ @tagName(kind);
}

pub const names = blk: {
    var result: [kinds.len * operations.len][]const u8 = undefined;
    for (kinds, 0..) |kind, i| for (operations, 0..) |op, j| {
        result[i * operations.len + j] = symbol(kind, op);
    };
    break :blk result;
};

pub fn exportAll() void {
    for (kinds) |kind| for (operations) |op| {
        const entry = switch (kind) {
            .b16 => &Short(.b16, op).run,
            .bf16 => &Short(.bf16, op).run,
            .b80 => &Wide(f80, op).run,
            .b128 => &Wide(f128, op).run,
            else => &Native(kind.nativeType(), op).run,
        };
        @export(entry, .{ .name = symbol(kind, op) });
    };
}

fn floatOperation(comptime op: Operation, a: anytype, b: @TypeOf(a)) @TypeOf(a) {
    @setFloatMode(.strict);
    const Float = @TypeOf(a);
    const software = Float == f80 or Float == f128;
    return switch (op) {
        .add => a + b,
        .sub => a - b,
        .mul => if (software) wide_arithmetic.multiply(a, b) else a * b,
        .div => if (software) wide_arithmetic.divide(a, b) else a / b,
    };
}

fn Native(comptime T: type, comptime op: Operation) type {
    return struct {
        fn run(a: T, b: T) callconv(.c) T {
            if (@typeInfo(T) == .float) return floatOperation(op, a, b);
            return switch (op) {
                .add => a +% b,
                .sub => a -% b,
                .mul => a *% b,
                .div => blk: {
                    // Wasm's div_s and div_u instructions trap on invalid pairs.
                    @setRuntimeSafety(false);
                    break :blk @divTrunc(a, b);
                },
            };
        }
    };
}

fn Short(comptime format: short.Format, comptime op: Operation) type {
    return struct {
        fn run(a: u32, b: u32) callconv(.c) u32 {
            return short.fromFloat(format, floatOperation(op, short.toFloat(format, @truncate(a)), short.toFloat(format, @truncate(b))));
        }
    };
}

fn Wide(comptime Float: type, comptime op: Operation) type {
    const Bits = @Int(.unsigned, @bitSizeOf(Float));
    return struct {
        fn decode(low: u64, high: u64) Float {
            const bits = wide.combine(low, high);
            if (Float == f80 and !wide.canonical(.b80, bits)) @trap();
            return @bitCast(@as(Bits, @truncate(bits)));
        }

        fn run(a_low: u64, a_high: u64, b_low: u64, b_high: u64, result: *[2]u64) callconv(.c) void {
            const bits: Bits = @bitCast(floatOperation(op, decode(a_low, a_high), decode(b_low, b_high)));
            result.* = .{ @truncate(bits), @intCast(bits >> 64) };
        }
    };
}
