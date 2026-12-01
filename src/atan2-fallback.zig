const std = @import("std");
const options = @import("options");

const fractional_bits = 384;
const unit = @as(u512, 1) << fractional_bits;
const fraction_mask = (@as(u64, 1) << 52) - 1;
const sign_mask = @as(u64, 1) << 63;

const Parts = struct {
    significand: u64,
    exponent: i32,

    fn unpack(bits: u64) Parts {
        const field: i32 = @intCast((bits >> 52) & 0x7ff);
        if (field == 0) return .{ .significand = bits & fraction_mask, .exponent = -1074 };
        return .{ .significand = (bits & fraction_mask) | (fraction_mask + 1), .exponent = field - 1075 };
    }
};

comptime {
    @export(&tinyAtan2, .{ .name = "cm_atan2_tiny", .visibility = .hidden });
}

fn tinyAtan2(y: f64, x: f64) callconv(.c) f64 {
    // CORE-MATH calls this only when its own rounding enclosure fails.
    const unresolved = std.math.nan(f64);
    if (options.uncertified_atan2) return unresolved;
    const y_bits: u64 = @bitCast(y);
    const x_bits: u64 = @bitCast(x);
    const x_parts = Parts.unpack(x_bits);
    const y_parts = Parts.unpack(y_bits);
    const shift = fractional_bits + y_parts.exponent - x_parts.exponent;
    if (x_bits == 0 or x_bits >= 0x7ff0000000000000 or
        y_bits & ~sign_mask >= 0x7ff0000000000000 or shift < 0 or shift > 459)
        return unresolved;

    const lo = divide(@as(u512, y_parts.significand) << @as(u9, @intCast(shift)), x_parts.significand).floor;
    const hi = lo + 1;
    if (lo < unit >> 200 or hi > unit >> 27) return unresolved;

    const square_lo = multiply(lo, lo, false);
    const square_hi = multiply(hi, hi, true);
    var power_lo = lo;
    var power_hi = hi;
    var bound_lo = lo;
    var bound_hi = hi;
    for (1..7) |term| {
        power_lo = multiply(power_lo, square_lo, false);
        power_hi = multiply(power_hi, square_hi, true);
        const odd = 2 * term + 1;
        const term_lo = divide(power_lo, odd).floor;
        const term_hi = divide(power_hi, odd).ceil;
        if (term % 2 == 0) {
            bound_lo += term_lo;
            bound_hi += term_hi;
        } else {
            bound_lo -= term_hi;
            bound_hi -= term_lo;
        }
    }

    // The first omitted term is negative and smaller than 2^-405 / 15.
    const rounded = roundPositive(bound_lo - 1);
    if (rounded != roundPositive(bound_hi)) return unresolved;
    return @bitCast(rounded | (y_bits & sign_mask));
}

fn divide(value: u512, denominator: u64) struct { floor: u512, ceil: u512 } {
    var floor: u512 = 0;
    var remainder: u128 = 0;
    var limb: usize = 8;
    while (limb > 0) {
        limb -= 1;
        const shift: u9 = @intCast(limb * 64);
        const limb_value: u64 = @truncate(value >> shift);
        const numerator = (remainder << 64) | limb_value;
        floor |= @as(u512, numerator / denominator) << shift;
        remainder = numerator % denominator;
    }
    return .{ .floor = floor, .ceil = floor + @intFromBool(remainder != 0) };
}

fn multiply(a: u512, b: u512, round_up: bool) u512 {
    const product = @as(u1024, a) * b;
    const adjustment = if (round_up) unit - 1 else 0;
    return @intCast((product + adjustment) >> fractional_bits);
}

fn roundPositive(value: u512) u64 {
    const leading: u16 = 511 - @clz(value);
    const shift: u9 = @intCast(leading - 52);
    const significand: u64 = @intCast(value >> shift);
    const halfway = @as(u512, 1) << (shift - 1);
    const residue = value & ((halfway << 1) - 1);
    const biased_exponent: u64 = leading + (1023 - fractional_bits);
    const increment = residue > halfway or (residue == halfway and significand & 1 == 1);
    return ((biased_exponent << 52) | (significand & fraction_mask)) + @intFromBool(increment);
}
