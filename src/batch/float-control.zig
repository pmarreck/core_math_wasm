const std = @import("std");
const integer = @import("integer.zig");
const p = @import("program.zig");

pub fn unary(comptime Float: type, self: anytype, op: p.Word) p.Status {
    if (comptime Float != f32 and Float != f64) return .arg_type;
    if (self.nf == 0) return .underflow;
    const top = &self.floats[self.nf - 1];
    top.* = switch (op) {
        .fneg => -top.*,
        .fabs => @abs(top.*),
        .floor => @floor(top.*),
        .ceil => @ceil(top.*),
        .ftrunc => @trunc(top.*),
        .fnearest => nearestEven(top.*),
        .fround => round(top.*),
        else => unreachable,
    };
    return .ok;
}

pub fn binary(comptime Float: type, self: anytype, op: p.Word) p.Status {
    if (comptime Float != f32 and Float != f64) return .arg_type;
    if (self.nf < 2) return .underflow;
    self.nf -= 1;
    const right = self.floats[self.nf];
    const left = &self.floats[self.nf - 1];
    left.* = if (op == .fmod) remainder(left.*, right) else extreme(left.*, right, op == .fmin);
    return .ok;
}

pub fn predicate(comptime Int: type, comptime Float: type, self: anytype, op: p.Word) p.Status {
    if (comptime Float != f32 and Float != f64) return .arg_type;
    const unary_predicate = op == .fisnan or op == .fisfinite;
    const count: usize = if (unary_predicate) 1 else 2;
    if (self.nf < count) return .underflow;
    self.nf -= count;
    const left = self.floats[self.nf];
    const right = if (unary_predicate) left else self.floats[self.nf + 1];
    return self.pushInt(integer.flag(Int, switch (op) {
        .@"f<" => left < right,
        .@"f<=" => left <= right,
        .@"f>" => left > right,
        .@"f>=" => left >= right,
        .@"f=" => left == right,
        .@"f<>" => left != right,
        .fisnan => std.math.isNan(left),
        .fisfinite => std.math.isFinite(left),
        else => unreachable,
    }));
}

fn round(value: anytype) @TypeOf(value) {
    @setFloatMode(.strict);
    // Subtracting the truncated value is exact for finite inputs. In
    // particular, a number immediately below +0.5 must round to zero.
    const whole = @trunc(value);
    const fraction = value - whole;
    if (fraction >= 0.5) return whole + 1;
    if (fraction < -0.5) return whole - 1;
    return whole;
}

fn nearestEven(value: anytype) @TypeOf(value) {
    @setFloatMode(.strict);
    const whole = @trunc(value);
    // Half-integral f32 and f64 inputs have an integral part representable as i64.
    if (@abs(value - whole) == 0.5 and @as(i64, @intFromFloat(whole)) & 1 == 0) return whole;
    return @round(value);
}

fn remainder(value: anytype, divisor: @TypeOf(value)) @TypeOf(value) {
    @setFloatMode(.strict);
    const Float = @TypeOf(value);
    if (!std.math.isFinite(value) or std.math.isNan(divisor) or divisor == 0) return std.math.nan(Float);
    if (std.math.isInf(divisor)) return value;
    return @rem(value, divisor);
}

fn extreme(left: anytype, right: @TypeOf(left), minimum: bool) @TypeOf(left) {
    @setFloatMode(.strict);
    const Float = @TypeOf(left);
    if (std.math.isNan(left) or std.math.isNan(right)) return std.math.nan(Float);
    if (left == 0 and right == 0) {
        const Bits = @Int(.unsigned, @bitSizeOf(Float));
        const a: Bits = @bitCast(left);
        const b: Bits = @bitCast(right);
        return @bitCast(if (minimum) a | b else a & b);
    }
    return if (minimum) @min(left, right) else @max(left, right);
}

export fn cm_fround32(value: f32) f32 {
    return round(value);
}

export fn cm_fround64(value: f64) f64 {
    return round(value);
}

export fn cm_fmod32(value: f32, divisor: f32) f32 {
    return remainder(value, divisor);
}

export fn cm_fmod64(value: f64, divisor: f64) f64 {
    return remainder(value, divisor);
}
