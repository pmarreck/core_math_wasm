const std = @import("std");
const rounding = @import("rounding.zig");
const p = @import("program.zig");

const Error = error{ DivideZero, Overflow };

pub fn apply(comptime Int: type, stack: *[p.max_stack]Int, depth: *usize, op: p.Word) p.Status {
    if (depth.* < 3) return .underflow;
    const options = op.scaledOptions();
    const start = depth.* - 3;
    const operands = stack[start..][0..3];
    const result = multiplyDivide(Int, operands[0], operands[1], operands[2], options.mode, options.remainder) catch |err| return switch (err) {
        error.DivideZero => .divide_zero,
        error.Overflow => .overflow,
    };
    operands[0] = if (options.remainder) result.remainder else result.quotient;
    depth.* = start + 1;
    if (options.remainder) {
        operands[1] = result.quotient;
        depth.* += 1;
    }
    return .ok;
}

fn Result(comptime Int: type) type {
    return struct { quotient: Int, remainder: Int };
}

fn multiplyDivide(comptime Int: type, a: Int, b: Int, divisor: Int, mode: p.Word, with_remainder: bool) Error!Result(Int) {
    if (divisor == 0) return error.DivideZero;
    if (Int == u32) return divide(Int, @as(u64, a) * b, @as(u64, divisor), mode, with_remainder);
    if (Int == i32) return divide(Int, @as(i64, a) * b, @as(i64, divisor), mode, with_remainder);
    if (a == @as(i32, @truncate(a)) and b == @as(i32, @truncate(b))) {
        return divide(Int, a * b, divisor, mode, with_remainder);
    }
    const product, const overflow = @mulWithOverflow(a, b);
    if (overflow == 0) return divide(Int, product, divisor, mode, with_remainder);

    const Wide = @Int(@typeInfo(Int).int.signedness, 2 * @bitSizeOf(Int));
    return divide(Int, @as(Wide, a) * b, @as(Wide, divisor), mode, with_remainder);
}

fn divide(comptime Int: type, product: anytype, divisor: @TypeOf(product), mode: p.Word, with_remainder: bool) Error!Result(Int) {
    const Width = @TypeOf(product);
    const signed = @typeInfo(Width).int.signedness == .signed;
    if (comptime signed) {
        if (product == std.math.minInt(Width) and divisor == -1) return error.Overflow;
    }
    const truncated = @divTrunc(product, divisor);
    if (mode == .div and !with_remainder) return .{ .quotient = std.math.cast(Int, truncated) orelse return error.Overflow, .remainder = 0 };

    // The truncated product fits, so deriving the remainder avoids a second
    // software division when the intermediate is wider than a Wasm integer.
    const remainder = product - truncated * divisor;
    const quotient = if (mode == .div) truncated else rounding.adjustQuotient(product, divisor, truncated, remainder, mode);
    const result = std.math.cast(Int, quotient) orelse return error.Overflow;
    if (!with_remainder) return .{ .quotient = result, .remainder = 0 };
    if (comptime !signed) {
        if (quotient != truncated) return error.Overflow;
    }
    // For signed operands, the exact remainder fits because its magnitude is
    // smaller than the divisor's. The rounded quotient can shift it by one divisor.
    const adjusted = if (quotient == truncated) remainder else if (quotient > truncated) remainder - divisor else remainder + divisor;
    return .{ .quotient = result, .remainder = std.math.cast(Int, adjusted) orelse return error.Overflow };
}
