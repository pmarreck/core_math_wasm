extern fn cr_sqrtq(x_low: u64, x_high: u64, out: *[2]u64) void;
extern fn cr_cbrtq(x_low: u64, x_high: u64, out: *[2]u64) void;
extern fn cr_rsqrtq(x_low: u64, x_high: u64, out: *[2]u64) void;
extern fn cr_hypotq(x_low: u64, x_high: u64, y_low: u64, y_high: u64, out: *[2]u64) void;

extern fn cr_expq(x_low: u64, x_high: u64, out: *[2]u64) void;
extern fn cr_exp2q(x_low: u64, x_high: u64, out: *[2]u64) void;
extern fn cr_exp10q(x_low: u64, x_high: u64, out: *[2]u64) void;
extern fn cr_expm1q(x_low: u64, x_high: u64, out: *[2]u64) void;
extern fn cr_logq(x_low: u64, x_high: u64, out: *[2]u64) void;

extern fn cr_asinq(x_low: u64, x_high: u64, out: *[2]u64) void;
extern fn cr_acosq(x_low: u64, x_high: u64, out: *[2]u64) void;
extern fn cr_atanq(x_low: u64, x_high: u64, out: *[2]u64) void;
extern fn cr_sinq(x_low: u64, x_high: u64, out: *[2]u64) void;
extern fn cr_cosq(x_low: u64, x_high: u64, out: *[2]u64) void;
extern fn cr_tanq(x_low: u64, x_high: u64, out: *[2]u64) void;
extern fn cr_atan2q(y_low: u64, y_high: u64, x_low: u64, x_high: u64, out: *[2]u64) void;

var scalar_result: [2]u64 = undefined;

export fn cm_binary128_buffer() usize {
    return @intFromPtr(&scalar_result);
}

pub fn sqrt(value: f128) f128 {
    return unary(cr_sqrtq, value);
}

pub fn cbrt(value: f128) f128 {
    return unary(cr_cbrtq, value);
}

pub fn rsqrt(value: f128) f128 {
    return unary(cr_rsqrtq, value);
}

pub fn exp(value: f128) f128 {
    return unary(cr_expq, value);
}

pub fn exp2(value: f128) f128 {
    return unary(cr_exp2q, value);
}

pub fn exp10(value: f128) f128 {
    return unary(cr_exp10q, value);
}

pub fn expm1(value: f128) f128 {
    return unary(cr_expm1q, value);
}

pub fn log(value: f128) f128 {
    return unary(cr_logq, value);
}

pub fn asin(value: f128) f128 {
    return unary(cr_asinq, value);
}

pub fn acos(value: f128) f128 {
    return unary(cr_acosq, value);
}

pub fn atan(value: f128) f128 {
    return unary(cr_atanq, value);
}

pub fn sin(value: f128) f128 {
    return unary(cr_sinq, value);
}

pub fn cos(value: f128) f128 {
    return unary(cr_cosq, value);
}

pub fn tan(value: f128) f128 {
    return unary(cr_tanq, value);
}

inline fn unary(comptime kernel: anytype, value: f128) f128 {
    const bits: [2]u64 = @bitCast(value);
    var result: [2]u64 = undefined;
    kernel(bits[0], bits[1], &result);
    return @bitCast(result);
}

inline fn binary(comptime kernel: anytype, x: f128, y: f128) f128 {
    const first: [2]u64 = @bitCast(x);
    const second: [2]u64 = @bitCast(y);
    var result: [2]u64 = undefined;
    kernel(first[0], first[1], second[0], second[1], &result);
    return @bitCast(result);
}

pub fn hypot(x: f128, y: f128) f128 {
    return binary(cr_hypotq, x, y);
}

pub fn atan2(y: f128, x: f128) f128 {
    return binary(cr_atan2q, y, x);
}
