const link = @import("kernel-link.zig");

var scalar_result: [2]u64 = undefined;

export fn cm_binary128_buffer() usize {
    return @intFromPtr(&scalar_result);
}

pub fn sqrt(value: f128) f128 {
    return unary("cr_sqrtq", value);
}

pub fn cbrt(value: f128) f128 {
    return unary("cr_cbrtq", value);
}

pub fn rsqrt(value: f128) f128 {
    return unary("cr_rsqrtq", value);
}

pub fn exp(value: f128) f128 {
    return unary("cr_expq", value);
}

pub fn exp2(value: f128) f128 {
    return unary("cr_exp2q", value);
}

pub fn exp10(value: f128) f128 {
    return unary("cr_exp10q", value);
}

pub fn expm1(value: f128) f128 {
    return unary("cr_expm1q", value);
}

pub fn log(value: f128) f128 {
    return unary("cr_logq", value);
}

pub fn asin(value: f128) f128 {
    return unary("cr_asinq", value);
}

pub fn acos(value: f128) f128 {
    return unary("cr_acosq", value);
}

pub fn atan(value: f128) f128 {
    return unary("cr_atanq", value);
}

pub fn sin(value: f128) f128 {
    return unary("cr_sinq", value);
}

pub fn cos(value: f128) f128 {
    return unary("cr_cosq", value);
}

pub fn tan(value: f128) f128 {
    return unary("cr_tanq", value);
}

inline fn unary(comptime symbol: []const u8, value: f128) f128 {
    const bits: [2]u64 = @bitCast(value);
    var result: [2]u64 = undefined;
    link.call(symbol, fn (u64, u64, *[2]u64) callconv(.c) void, .{ bits[0], bits[1], &result });
    return @bitCast(result);
}

inline fn binary(comptime symbol: []const u8, x: f128, y: f128) f128 {
    const first: [2]u64 = @bitCast(x);
    const second: [2]u64 = @bitCast(y);
    var result: [2]u64 = undefined;
    link.call(symbol, fn (u64, u64, u64, u64, *[2]u64) callconv(.c) void, .{ first[0], first[1], second[0], second[1], &result });
    return @bitCast(result);
}

pub fn hypot(x: f128, y: f128) f128 {
    return binary("cr_hypotq", x, y);
}

pub fn atan2(y: f128, x: f128) f128 {
    return binary("cr_atan2q", y, x);
}
