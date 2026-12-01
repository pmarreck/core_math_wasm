const short = @import("../batch/short-float.zig");
extern fn cr_sqrtf16(bits: u32) u32;

// The upstream short-format square roots widen exactly to f32, take sqrtf,
// then round once to the selected destination format.
pub fn sqrt(format: short.Format, bits: u16) u16 {
    if (format == .b16) return @intCast(cr_sqrtf16(bits));
    return sqrtBfloat(bits);
}

fn sqrtBfloat(bits: u16) u16 {
    @setFloatMode(.strict);
    const value: f32 = @floatCast(short.toFloat(.bf16, bits));
    return short.fromFloat(.bf16, @sqrt(value));
}

export fn cr_sqrt_bf16(bits: u32) u32 {
    return sqrtBfloat(@truncate(bits));
}
