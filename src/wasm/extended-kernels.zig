extern fn cr_rsqrtl(mantissa: u64, sign_exponent: u64, out: *[2]u64) void;

var scalar_result: [2]u64 = undefined;

export fn cm_binary80_buffer() usize {
    return @intFromPtr(&scalar_result);
}

pub fn rsqrt(input: f80) f80 {
    const bits: u80 = @bitCast(input);
    var result: [2]u64 = undefined;
    cr_rsqrtl(@truncate(bits), @truncate(bits >> 64), &result);
    return @bitCast(@as(u80, @truncate(result[1])) << 64 | result[0]);
}
