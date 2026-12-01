extern fn cr_sqrtq(x_low: u64, x_high: u64, out: *[2]u64) void;
extern fn cr_cbrtq(x_low: u64, x_high: u64, out: *[2]u64) void;
extern fn cr_rsqrtq(x_low: u64, x_high: u64, out: *[2]u64) void;
extern fn cr_hypotq(x_low: u64, x_high: u64, y_low: u64, y_high: u64, out: *[2]u64) void;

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

inline fn unary(comptime kernel: anytype, value: f128) f128 {
    const bits: [2]u64 = @bitCast(value);
    var result: [2]u64 = undefined;
    kernel(bits[0], bits[1], &result);
    return @bitCast(result);
}

pub fn hypot(x: f128, y: f128) f128 {
    const first: [2]u64 = @bitCast(x);
    const second: [2]u64 = @bitCast(y);
    var result: [2]u64 = undefined;
    cr_hypotq(first[0], first[1], second[0], second[1], &result);
    return @bitCast(result);
}
