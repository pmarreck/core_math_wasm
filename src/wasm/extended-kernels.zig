const link = @import("kernel-link.zig");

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

inline fn unary(comptime symbol: []const u8, input: f80) f80 {
    const bits: u80 = @bitCast(input);
    var result: [2]u64 = undefined;
    link.call(symbol, fn (u64, u64, *[2]u64) callconv(.c) void, .{ @as(u64, @truncate(bits)), @as(u64, @truncate(bits >> 64)), &result });
    return fromLimbs(result);
}

pub fn rsqrt(input: f80) f80 {
    return unary("cr_rsqrtl", input);
}

pub fn cbrt(input: f80) f80 {
    return unary("cr_cbrtl", input);
}

pub fn exp(input: f80) f80 {
    return unary("cr_expl", input);
}

pub fn exp2(input: f80) f80 {
    return unary("cr_exp2l", input);
}

pub fn log2(input: f80) f80 {
    return unary("cr_log2l", input);
}

inline fn binary(comptime symbol: []const u8, x: f80, y: f80) f80 {
    const left: u80 = @bitCast(x);
    const right: u80 = @bitCast(y);
    var result: [2]u64 = undefined;
    link.call(symbol, fn (u64, u64, u64, u64, *[2]u64) callconv(.c) void, .{
        @as(u64, @truncate(left)),  @as(u64, @truncate(left >> 64)),
        @as(u64, @truncate(right)), @as(u64, @truncate(right >> 64)),
        &result,
    });
    return fromLimbs(result);
}

pub fn hypot(x: f80, y: f80) f80 {
    return binary("cr_hypotl", x, y);
}

pub fn atan2(y: f80, x: f80) f80 {
    return binary("cr_atan2l", y, x);
}

pub fn pow(base: f80, exponent: f80) f80 {
    return binary("cr_powl", base, exponent);
}
