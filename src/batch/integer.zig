const std = @import("std");
const p = @import("program.zig");

pub const Error = error{ Boolean, ShiftRange, ExponentRange, Overflow, WorkLimit };

pub fn status(err: Error) p.Status {
    return switch (err) {
        error.Boolean => .boolean,
        error.ShiftRange => .shift_range,
        error.ExponentRange => .exponent_range,
        error.Overflow => .overflow,
        error.WorkLimit => .work_limit,
    };
}

pub fn flag(comptime Int: type, value: bool) Int {
    return 0 -% @as(Int, @intFromBool(value));
}

fn isFlag(value: anytype) bool {
    return value == 0 or value == flag(@TypeOf(value), true);
}

pub fn unary(comptime Int: type, op: p.Word, a: Int) Error!Int {
    return switch (op) {
        .not => if (isFlag(a)) ~a else error.Boolean,
        .bnot => ~a,
        .@"0<>" => flag(Int, a != 0),
        .@"2*" => shiftLeft(Int, a, 1),
        .@"2/" => a >> 1,
        else => unreachable,
    };
}

pub fn binary(comptime Int: type, op: p.Word, a: Int, b: Int, remaining: *u32) Error!Int {
    switch (op) {
        .@"and", .@"or", .xor => if (!isFlag(a) or !isFlag(b)) return error.Boolean,
        else => {},
    }
    return switch (op) {
        .@"<" => flag(Int, a < b),
        .@">" => flag(Int, a > b),
        .@"<>" => flag(Int, a != b),
        .@"=" => flag(Int, a == b),
        .@"and", .band => a & b,
        .@"or", .bor => a | b,
        .xor, .bxor => a ^ b,
        .@"<<", .@">>" => blk: {
            if (b < 0 or b >= @bitSizeOf(Int)) return error.ShiftRange;
            const shift: std.math.Log2Int(Int) = @intCast(b);
            break :blk if (op == .@"<<") shiftLeft(Int, a, shift) else a >> shift;
        },
        .@"**" => power(Int, a, b, remaining),
        else => unreachable,
    };
}

fn shiftLeft(comptime Int: type, a: Int, shift: std.math.Log2Int(Int)) Error!Int {
    const result = a << shift;
    if (result >> shift != a) return error.Overflow;
    return result;
}

fn multiply(comptime Int: type, a: Int, b: Int, remaining: *u32) Error!Int {
    if (remaining.* == 0) return error.WorkLimit;
    remaining.* -= 1;
    const result, const overflow = @mulWithOverflow(a, b);
    if (overflow != 0) return error.Overflow;
    return result;
}

fn power(comptime Int: type, base: Int, exponent: Int, remaining: *u32) Error!Int {
    if (exponent < 0) return error.ExponentRange;
    if (exponent == 0) return 1;
    // Avoid multiplications for bases whose powers are known exactly.
    if (base == 0 or base == 1) return base;
    if (comptime @typeInfo(Int).int.signedness == .signed) {
        if (base == -1) return if (exponent & 1 == 0) 1 else -1;
    }
    var n: u64 = @intCast(exponent);
    var factor = base;
    var result: Int = 1;
    while (true) {
        if (n & 1 != 0) result = try multiply(Int, result, factor, remaining);
        n >>= 1;
        if (n == 0) return result;
        factor = try multiply(Int, factor, factor, remaining);
    }
}
