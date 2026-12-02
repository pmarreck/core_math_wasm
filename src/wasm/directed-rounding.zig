const std = @import("std");

comptime {
    _ = @import("ieee.zig");
    _ = @import("directed-binary32-abi.zig");
}

pub const Direction = @import("rounding-mode.zig").Direction;
const Relation = enum { below, exact, above };
var direction: Direction = .nearest_even;

pub fn setDirection(value: Direction) Direction {
    const previous = direction;
    direction = value;
    return previous;
}

export fn cm_fesetround(value: u32) u32 {
    if (value > @backingInt(Direction.toward_zero)) return 1;
    direction = @fromBackingInt(@intCast(value));
    return 0;
}

export fn cm_fegetround() u32 {
    return @backingInt(direction);
}

fn next(comptime T: type, value: T, upward: bool) T {
    const Bits = @Int(.unsigned, @bitSizeOf(T));
    const bits: Bits = @bitCast(value);
    const sign = @as(Bits, 1) << (@bitSizeOf(T) - 1);
    if (value == 0) return @bitCast(@as(Bits, 1) | if (upward) 0 else sign);
    return @bitCast(if (upward != (bits & sign != 0)) bits + 1 else bits - 1);
}

fn direct(comptime T: type, rounded: T, relation: Relation) T {
    const limit: Direction = if (direction == .toward_zero)
        (if (std.math.signbit(rounded)) .upward else .downward)
    else
        direction;
    if (limit == .upward and relation == .above) return next(T, rounded, true);
    if (limit == .downward and relation == .below) return next(T, rounded, false);
    return rounded;
}

fn Wide(comptime T: type) type {
    return if (T == f32) f64 else f128;
}

fn relationOf(a: anytype, b: @TypeOf(a)) Relation {
    if (a > b) return .above;
    if (a < b) return .below;
    return .exact;
}

fn fromParts(comptime T: type, high: Wide(T), residual: Wide(T)) T {
    @setFloatMode(.strict);
    const nearest: T = @floatCast(high);
    const cmp = relationOf(high, @floatCast(nearest));
    // A rounding residual cannot cross another distinct value at this precision.
    return direct(T, nearest, if (cmp == .exact) relationOf(residual, 0) else cmp);
}

fn sum(comptime T: type, a: Wide(T), b: Wide(T)) T {
    @setFloatMode(.strict);
    const high = a + b;
    if (high == 0 and direction == .downward and std.math.signbit(a) != std.math.signbit(b)) return -0.0;
    const partial = high - a;
    const residual = (a - (high - partial)) + (b - partial);
    return fromParts(T, high, residual);
}

fn add(comptime T: type, a: T, b: T) T {
    @setFloatMode(.strict);
    const rounded = a + b;
    if (direction == .nearest_even or !std.math.isFinite(a) or !std.math.isFinite(b)) return rounded;
    if (std.math.isInf(rounded)) return direct(T, rounded, if (rounded > 0) .below else .above);
    if (rounded == 0 and direction == .downward and std.math.signbit(a) != std.math.signbit(b)) return -0.0;
    // FastTwoSum gives the exact residual of a finite sum under nearest-even.
    const large, const small = if (@abs(a) >= @abs(b)) .{ a, b } else .{ b, a };
    return direct(T, rounded, relationOf(small - (rounded - large), 0));
}

fn multiply(comptime T: type, a: T, b: T) T {
    @setFloatMode(.strict);
    if (direction == .nearest_even or !std.math.isFinite(a) or !std.math.isFinite(b)) return a * b;
    if (T == f64) {
        const rounded = a * b;
        if (std.math.isNormal(a) and std.math.isNormal(b) and std.math.isNormal(rounded) and @abs(rounded) != 0x1p-1022) {
            // Compare the full significand product with the nearest-even result.
            const a_bits: u64 = @bitCast(a);
            const b_bits: u64 = @bitCast(b);
            const leading = @as(u64, 1) << 52;
            const product = @as(u128, leading | (a_bits & (leading - 1))) * (leading | (b_bits & (leading - 1)));
            const shift: u7 = if (product >> 105 == 0) 52 else 53;
            const truncated = product >> shift;
            const remainder = product - (truncated << shift);
            if (remainder == 0) return rounded;
            const halfway = @as(u128, 1) << (shift - 1);
            const rounded_up = remainder > halfway or (remainder == halfway and truncated & 1 != 0);
            const exact_is_lower = rounded_up != std.math.signbit(rounded);
            return direct(T, rounded, if (exact_is_lower) .below else .above);
        }
    }
    return fromParts(T, @as(Wide(T), a) * @as(Wide(T), b), 0);
}

fn divide(comptime T: type, a: T, b: T) T {
    @setFloatMode(.strict);
    const rounded = a / b;
    if (direction == .nearest_even or b == 0 or !std.math.isFinite(a) or !std.math.isFinite(b)) return rounded;
    if (std.math.isInf(rounded)) return direct(T, rounded, if (rounded > 0) .below else .above);
    const product = @as(Wide(T), rounded) * @as(Wide(T), b);
    return direct(T, rounded, if (b > 0) relationOf(@as(Wide(T), a), product) else relationOf(product, a));
}

fn fused(comptime T: type, a: T, b: T, c: T) T {
    @setFloatMode(.strict);
    if (direction == .nearest_even or !std.math.isFinite(a) or !std.math.isFinite(b) or !std.math.isFinite(c))
        return @mulAdd(T, a, b, c);
    return sum(T, @as(Wide(T), a) * @as(Wide(T), b), @floatCast(c));
}

fn squareRoot(comptime T: type, input: T) T {
    @setFloatMode(.strict);
    const rounded = @sqrt(input);
    if (direction == .nearest_even or input <= 0 or !std.math.isFinite(input)) return rounded;
    const squared = @as(Wide(T), rounded) * @as(Wide(T), rounded);
    return direct(T, rounded, relationOf(@as(Wide(T), input), squared));
}

pub export fn cm_fadd_f32(a: f32, b: f32) f32 {
    return add(f32, a, b);
}
export fn cm_fadd_f64(a: f64, b: f64) f64 {
    return add(f64, a, b);
}
pub export fn cm_fsub_f32(a: f32, b: f32) f32 {
    return add(f32, a, -b);
}
export fn cm_fsub_f64(a: f64, b: f64) f64 {
    return add(f64, a, -b);
}
pub export fn cm_fmul_f32(a: f32, b: f32) f32 {
    return multiply(f32, a, b);
}
export fn cm_fmul_f64(a: f64, b: f64) f64 {
    return multiply(f64, a, b);
}
pub export fn cm_fdiv_f32(a: f32, b: f32) f32 {
    return divide(f32, a, b);
}
export fn cm_fdiv_f64(a: f64, b: f64) f64 {
    return divide(f64, a, b);
}
export fn cm_fma_f32(a: f32, b: f32, c: f32) f32 {
    return fused(f32, a, b, c);
}
export fn cm_fma_f64(a: f64, b: f64, c: f64) f64 {
    return fused(f64, a, b, c);
}
pub export fn cm_sqrt_f32(value: f32) f32 {
    return squareRoot(f32, value);
}
export fn cm_sqrt_f64(value: f64) f64 {
    return squareRoot(f64, value);
}

pub export fn cm_fptrunc_f32_f64(value: f64) f32 {
    if (direction == .nearest_even or !std.math.isFinite(value)) return @floatCast(value);
    return fromParts(f32, value, 0);
}

pub fn integerToSingle(value: i64) f32 {
    const nearest: f32 = @floatFromInt(value);
    if (direction == .nearest_even) return nearest;
    return direct(f32, nearest, relationOf(@as(f128, @floatFromInt(value)), @as(f128, nearest)));
}
fn convertInteger(comptime T: type, value: anytype) T {
    if (direction == .nearest_even) return @floatFromInt(value);
    return fromParts(T, @floatFromInt(value), 0);
}

export fn cm_sitofp_f32_i32(value: i32) f32 {
    return convertInteger(f32, value);
}
export fn cm_sitofp_f64_i32(value: i32) f64 {
    return @floatFromInt(value);
}
export fn cm_sitofp_f64_i64(value: i64) f64 {
    return convertInteger(f64, value);
}
export fn cm_uitofp_f32_i32(value: u32) f32 {
    return convertInteger(f32, value);
}
export fn cm_uitofp_f64_i64(value: u64) f64 {
    return convertInteger(f64, value);
}
