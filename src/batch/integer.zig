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

fn flag(value: bool) i64 {
    return -@as(i64, @intFromBool(value));
}

fn isFlag(value: i64) bool {
    return value == 0 or value == -1;
}

pub fn unary(op: p.Word, a: i64) Error!i64 {
    return switch (op) {
        .not => if (isFlag(a)) ~a else error.Boolean,
        .bnot => ~a,
        .@"0<>" => flag(a != 0),
        .@"2*" => shiftLeft(a, 1),
        .@"2/" => a >> 1,
        else => unreachable,
    };
}

pub fn binary(op: p.Word, a: i64, b: i64, remaining: *u32) Error!i64 {
    switch (op) {
        .@"and", .@"or", .xor => if (!isFlag(a) or !isFlag(b)) return error.Boolean,
        else => {},
    }
    return switch (op) {
        .@"<" => flag(a < b),
        .@">" => flag(a > b),
        .@"<>" => flag(a != b),
        .@"=" => flag(a == b),
        .@"and", .band => a & b,
        .@"or", .bor => a | b,
        .xor, .bxor => a ^ b,
        .@"<<", .@">>" => blk: {
            if (b < 0 or b >= 64) return error.ShiftRange;
            const shift: u6 = @intCast(b);
            break :blk if (op == .@"<<") shiftLeft(a, shift) else a >> shift;
        },
        .@"**" => power(a, b, remaining),
        else => unreachable,
    };
}

fn shiftLeft(a: i64, shift: u6) Error!i64 {
    const result = a << shift;
    if (result >> shift != a) return error.Overflow;
    return result;
}

fn multiply(a: i64, b: i64, remaining: *u32) Error!i64 {
    if (remaining.* == 0) return error.WorkLimit;
    remaining.* -= 1;
    const result, const overflow = @mulWithOverflow(a, b);
    if (overflow != 0) return error.Overflow;
    return result;
}

fn power(base: i64, exponent: i64, remaining: *u32) Error!i64 {
    if (exponent < 0) return error.ExponentRange;
    if (exponent == 0) return 1;
    // Avoid multiplications for bases whose powers are known exactly.
    if (base == 0 or base == 1) return base;
    if (base == -1) return if (exponent & 1 == 0) 1 else -1;
    var n: u64 = @intCast(exponent);
    var factor = base;
    var result: i64 = 1;
    while (true) {
        if (n & 1 != 0) result = try multiply(result, factor, remaining);
        n >>= 1;
        if (n == 0) return result;
        factor = try multiply(factor, factor, remaining);
    }
}
