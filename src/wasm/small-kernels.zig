const short = @import("../batch/short-float.zig");
const bfloat = @import("../batch/bfloat.zig");
extern fn cr_sqrtf16(bits: u32) u32;
extern fn coremath_cr_asin_bf16(f32) f32;
extern fn coremath_cr_acos_bf16(f32) f32;
extern fn coremath_cr_atan_bf16(f32) f32;

// The upstream short-format square roots widen exactly to f32, take sqrtf,
// then round once to the selected destination format.
pub fn sqrt(format: short.Format, bits: u16) u16 {
    if (format == .b16) return @intCast(cr_sqrtf16(bits));
    return sqrtBfloat(bits);
}

fn sqrtBfloat(bits: u16) u16 {
    @setFloatMode(.strict);
    return bfloat.fromF32(@sqrt(bfloat.toF32(bits)));
}

export fn cr_sqrt_bf16(bits: u32) u32 {
    return sqrtBfloat(@truncate(bits));
}

export fn cr_asin_bf16(bits: u32) u32 {
    return bfloat.fromF32(coremath_cr_asin_bf16(bfloat.toF32(@truncate(bits))));
}

export fn cr_acos_bf16(bits: u32) u32 {
    return bfloat.fromF32(coremath_cr_acos_bf16(bfloat.toF32(@truncate(bits))));
}

export fn cr_atan_bf16(bits: u32) u32 {
    return bfloat.fromF32(coremath_cr_atan_bf16(bfloat.toF32(@truncate(bits))));
}
