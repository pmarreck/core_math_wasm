const p = @import("program.zig");
const std = @import("std");

// The caller checks zero divisors and minInt / -1 before either operation.
pub fn divide(a: anytype, b: @TypeOf(a), op: p.Word) @TypeOf(a) {
    const quotient = @divTrunc(a, b);
    const remainder = @rem(a, b);
    return adjustQuotient(a, b, quotient, remainder, op);
}

pub inline fn adjustQuotient(a: anytype, b: @TypeOf(a), quotient: @TypeOf(a), remainder: @TypeOf(a), op: p.Word) @TypeOf(a) {
    if (remainder == 0) return quotient;
    const negative = (a < 0) != (b < 0);
    return switch (op) {
        .div_floor => if (negative) quotient - 1 else quotient,
        .div_ceil => if (negative) quotient else quotient + 1,
        .div_nearest_even => blk: {
            const distance = @abs(remainder);
            // Compare distance to the other integer without doubling and
            // overflowing a signed i64 for the largest divisors.
            const other = @abs(b) - distance;
            if (distance < other or (distance == other and quotient & 1 == 0)) break :blk quotient;
            break :blk if (negative) quotient - 1 else quotient + 1;
        },
        else => unreachable,
    };
}

// The caller has established a finite value within the signed i64 range.
pub fn nearestEven(n: f64) i64 {
    @setFloatMode(.strict);
    const lower = @floor(n);
    const integer: i64 = @intFromFloat(lower);
    if (n == lower) return integer;
    // If n has a fractional bit, the half-integer between its two adjacent
    // integers is representable as f64.
    const halfway = lower + 0.5;
    if (n < halfway or (n == halfway and integer & 1 == 0)) return integer;
    return integer + 1;
}

pub fn wideInt(comptime Int: type, value: anytype, op: p.Word) ?Int {
    @setFloatMode(.strict);
    // Bound the parity conversion even when rounding would move a value
    // across the eventual i64 range boundary.
    if (!(value >= -0x1p64 and value < 0x1p64)) return null;
    const rounded = switch (op) {
        .to_int => @trunc(value),
        .to_int_floor => @floor(value),
        .to_int_ceil => @ceil(value),
        .to_int_nearest_even => blk: {
            const lower = @floor(value);
            const delta = value - lower;
            const integer: i128 = @intFromFloat(lower);
            break :blk if (delta > 0.5 or (delta == 0.5 and integer & 1 != 0)) lower + 1 else lower;
        },
        else => unreachable,
    };
    if (!(rounded >= -0x1p63 and rounded < 0x1p63)) return null;
    return std.math.cast(Int, @as(i64, @intFromFloat(rounded)));
}
