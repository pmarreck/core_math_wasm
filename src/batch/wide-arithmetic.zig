const std = @import("std");

pub fn multiply(a: anytype, b: @TypeOf(a)) @TypeOf(a) {
    return Arithmetic(@TypeOf(a)).multiply(a, b);
}

pub fn divide(a: anytype, b: @TypeOf(a)) @TypeOf(a) {
    return Arithmetic(@TypeOf(a)).divide(a, b);
}

fn Arithmetic(comptime Float: type) type {
    return struct {
        const explicit_bit = Float == f80;
        const precision = if (explicit_bit) 64 else 113;
        const fraction_bits = precision - 1;
        const exponent_shift = if (explicit_bit) precision else fraction_bits;
        const bias = 16383;
        const minimum_exponent = 1 - bias;
        const largest_field = 0x7fff;
        const integer_bit = @as(u128, 1) << fraction_bits;
        const fraction_mask = integer_bit - 1;
        const Bits = @Int(.unsigned, @bitSizeOf(Float));
        const Product = if (explicit_bit) u128 else u256;

        const Finite = struct {
            significand: u128,
            exponent: i32,
        };

        // Decode and normalize a nonzero finite operand. Handle the IEEE
        // special cases using the compiler's floating-point operations.
        fn normalized(value: Float) ?Finite {
            const bits: Bits = @bitCast(value);
            const field: i32 = @intCast((bits >> exponent_shift) & largest_field);
            if (field == largest_field) return null;
            const fraction = bits & fraction_mask;
            if (field != 0) return .{ .significand = integer_bit | fraction, .exponent = field - bias };
            if (fraction == 0) return null;
            const raw: u128 = fraction;
            const distance: u7 = @intCast(@clz(raw) - (128 - precision));
            return .{ .significand = raw << distance, .exponent = minimum_exponent - @as(i32, distance) };
        }

        fn withSign(negative: bool, field: u16, significand: u128) Float {
            const sign: Bits = @as(Bits, @intFromBool(negative)) << (@bitSizeOf(Float) - 1);
            const stored: Bits = @intCast(if (explicit_bit) significand else significand & fraction_mask);
            return @bitCast(sign | (@as(Bits, field) << exponent_shift) | stored);
        }

        fn pack(significand: u128, exponent: i32, negative: bool) Float {
            const carry = significand == integer_bit << 1;
            const final_exponent = exponent + @intFromBool(carry);
            const final_significand = if (carry) integer_bit else significand;
            if (final_exponent > bias) return withSign(negative, largest_field, integer_bit);
            const field: u16 = if (final_significand < integer_bit) 0 else @intCast(final_exponent + bias);
            return withSign(negative, field, final_significand);
        }

        fn multiply(a: Float, b: Float) Float {
            const left = normalized(a) orelse return a * b;
            const right = normalized(b) orelse return a * b;
            const negative = std.math.signbit(a) != std.math.signbit(b);
            const product = @as(Product, left.significand) * @as(Product, right.significand);
            const leading: i32 = @intCast(@bitSizeOf(Product) - 1 - @clz(product));
            const exponent = left.exponent + right.exponent + leading - 2 * fraction_bits;
            const effective = @max(exponent, minimum_exponent);
            // Round the full product directly to the target significand or
            // subnormal grid, with the low bits available for the tie test.
            const scale = leading - fraction_bits + effective - exponent;
            if (scale >= @bitSizeOf(Product)) return withSign(negative, 0, 0);
            const shift: std.math.Log2Int(Product) = @intCast(scale);
            const truncated: u128 = @intCast(product >> shift);
            const half = @as(Product, 1) << (shift - 1);
            const remainder = product & (half | (half - 1));
            const up = remainder > half or (remainder == half and truncated & 1 != 0);
            return pack(truncated + @intFromBool(up), effective, negative);
        }

        fn divide(a: Float, b: Float) Float {
            const left = normalized(a) orelse return a / b;
            const right = normalized(b) orelse return a / b;
            const negative = std.math.signbit(a) != std.math.signbit(b);
            const extra: i32 = @intFromBool(left.significand < right.significand);
            const exponent = left.exponent - right.exponent - extra;
            const effective = @max(exponent, minimum_exponent);
            // Scale the exact rational onto the target grid before rounding.
            const shift = fraction_bits + extra + exponent - effective;
            if (shift < -1) return withSign(negative, 0, 0);
            const divisor = if (shift < 0) right.significand << 1 else right.significand;
            const quotient, const remainder = if (shift < 0)
                .{ @as(u128, 0), left.significand }
            else
                quotientRemainder(left.significand, divisor, @intCast(shift));
            const distance = divisor - remainder;
            const up = remainder > distance or (remainder == distance and quotient & 1 != 0);
            return pack(quotient + @intFromBool(up), effective, negative);
        }

        fn quotientRemainder(a: u128, b: u128, shift: u7) struct { u128, u128 } {
            if (explicit_bit) {
                const numerator = a << shift;
                const quotient = numerator / b;
                return .{ quotient, numerator - quotient * b };
            }
            // Both significands fit in 113 bits. The long division shifts
            // their remainder by one bit at a time and takes at most 113 steps.
            var quotient: u128 = @intFromBool(a >= b);
            var remainder = if (a >= b) a - b else a;
            for (0..shift) |_| {
                quotient <<= 1;
                remainder <<= 1;
                if (remainder >= b) {
                    remainder -= b;
                    quotient |= 1;
                }
            }
            return .{ quotient, remainder };
        }
    };
}
