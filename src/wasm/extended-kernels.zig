extern fn cr_rsqrtl(mantissa: u64, sign_exponent: u64, out: *[2]u64) void;
extern fn cr_cbrtl(mantissa: u64, sign_exponent: u64, out: *[2]u64) void;
extern fn cr_expl(mantissa: u64, sign_exponent: u64, out: *[2]u64) void;
extern fn cr_exp2l(mantissa: u64, sign_exponent: u64, out: *[2]u64) void;
extern fn cr_log2l(mantissa: u64, sign_exponent: u64, out: *[2]u64) void;
extern fn cr_hypotl(x_low: u64, x_high: u64, y_low: u64, y_high: u64, out: *[2]u64) void;
extern fn cr_atan2l(y_low: u64, y_high: u64, x_low: u64, x_high: u64, out: *[2]u64) void;
extern fn cr_powl(x_low: u64, x_high: u64, y_low: u64, y_high: u64, out: *[2]u64) void;

comptime {
    _ = @import("extended-angle.zig");
}

var scalar_result: [2]u64 = undefined;

export fn cm_binary80_buffer() usize {
    return @intFromPtr(&scalar_result);
}

inline fn fromLimbs(limbs: [2]u64) f80 {
    return @bitCast((@as(u80, @truncate(limbs[1])) << 64) | limbs[0]);
}

inline fn unary(comptime kernel: anytype, input: f80) f80 {
    const bits: u80 = @bitCast(input);
    var result: [2]u64 = undefined;
    kernel(@truncate(bits), @truncate(bits >> 64), &result);
    return fromLimbs(result);
}

pub fn rsqrt(input: f80) f80 {
    return unary(cr_rsqrtl, input);
}

pub fn cbrt(input: f80) f80 {
    return unary(cr_cbrtl, input);
}

pub fn exp(input: f80) f80 {
    return unary(cr_expl, input);
}

pub fn exp2(input: f80) f80 {
    return unary(cr_exp2l, input);
}

pub fn log2(input: f80) f80 {
    return unary(cr_log2l, input);
}

inline fn binary(comptime kernel: anytype, x: f80, y: f80) f80 {
    const left: u80 = @bitCast(x);
    const right: u80 = @bitCast(y);
    var result: [2]u64 = undefined;
    kernel(@truncate(left), @truncate(left >> 64), @truncate(right), @truncate(right >> 64), &result);
    return fromLimbs(result);
}

pub fn hypot(x: f80, y: f80) f80 {
    return binary(cr_hypotl, x, y);
}

pub fn atan2(y: f80, x: f80) f80 {
    return binary(cr_atan2l, y, x);
}

pub fn pow(base: f80, exponent: f80) f80 {
    return binary(cr_powl, base, exponent);
}
