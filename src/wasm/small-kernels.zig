const short = @import("../batch/short-float.zig");
const bfloat = @import("../batch/bfloat.zig");
const options = @import("options");
const link = @import("kernel-link.zig");

comptime {
    for (options.kernel_symbols) |symbol| {
        if (@hasDecl(@This(), symbol)) @export(&@field(@This(), symbol), .{ .name = symbol });
    }
}

extern fn coremath_cr_asin_bf16(f32) f32;
extern fn coremath_cr_acos_bf16(f32) f32;
extern fn coremath_cr_atan_bf16(f32) f32;
extern fn coremath_cr_sin_bf16(f32) f32;
extern fn coremath_cr_cos_bf16(f32) f32;
extern fn coremath_cr_tan_bf16(f32) f32;
extern fn coremath_cr_exp_bf16(f32) f32;
extern fn coremath_cr_log_bf16(f32) f32;
extern fn coremath_cr_cbrt_bf16(f32) f32;
extern fn coremath_cr_rsqrt_bf16(f32) f32;
extern fn coremath_cr_exp2_bf16(f32) f32;
extern fn coremath_cr_expm1_bf16(f32) f32;
extern fn coremath_cr_log1p_bf16(f32) f32;
extern fn coremath_cr_log2_bf16(f32) f32;
extern fn coremath_cr_log10_bf16(f32) f32;
extern fn coremath_cr_acosh_bf16(f32) f32;
extern fn coremath_cr_asinh_bf16(f32) f32;
extern fn coremath_cr_atanh_bf16(f32) f32;
extern fn coremath_cr_cosh_bf16(f32) f32;
extern fn coremath_cr_sinh_bf16(f32) f32;
extern fn coremath_cr_tanh_bf16(f32) f32;
extern fn coremath_cr_sinpi_bf16(f32) f32;
extern fn coremath_cr_cospi_bf16(f32) f32;
extern fn coremath_cr_tanpi_bf16(f32) f32;
extern fn coremath_cr_asinpi_bf16(f32) f32;
extern fn coremath_cr_acospi_bf16(f32) f32;
extern fn coremath_cr_atanpi_bf16(f32) f32;
extern fn coremath_cr_exp10_bf16(f32) f32;
extern fn coremath_cr_exp2m1_bf16(f32) f32;
extern fn coremath_cr_exp10m1_bf16(f32) f32;
extern fn coremath_cr_log2p1_bf16(f32) f32;
extern fn coremath_cr_log10p1_bf16(f32) f32;
extern fn coremath_cr_erf_bf16(f32) f64;
extern fn coremath_cr_erfc_bf16(f32) f64;
extern fn coremath_cr_lgamma_bf16(f32) f64;
extern fn coremath_cr_tgamma_bf16(f32) f64;
extern fn coremath_cr_hypot_bf16(f32, f32) f64;
extern fn coremath_cr_pow_bf16(f32, f32) f64;
extern fn coremath_cr_atan2_bf16(f32, f32) f64;
extern fn coremath_cr_atan2pi_bf16(f32, f32) f64;
extern fn coremath_cr_compound_bf16(f32, f32) f32;

// The upstream short-format square roots widen exactly to f32, take sqrtf,
// then round once to the selected destination format.
pub fn sqrt(format: short.Format, bits: u16) u16 {
    if (format == .b16) return @intCast(link.call("cr_sqrtf16", fn (u32) callconv(.c) u32, .{bits}));
    return sqrtBfloat(bits);
}

fn sqrtBfloat(bits: u16) u16 {
    @setFloatMode(.strict);
    return bfloat.fromF32(@sqrt(bfloat.toF32(bits)));
}

pub fn cr_sqrt_bf16(bits: u32) callconv(.c) u32 {
    return sqrtBfloat(@truncate(bits));
}

pub fn cr_asin_bf16(bits: u32) callconv(.c) u32 {
    return bfloat.fromF32(coremath_cr_asin_bf16(bfloat.toF32(@truncate(bits))));
}

pub fn cr_acos_bf16(bits: u32) callconv(.c) u32 {
    return bfloat.fromF32(coremath_cr_acos_bf16(bfloat.toF32(@truncate(bits))));
}

pub fn cr_atan_bf16(bits: u32) callconv(.c) u32 {
    return bfloat.fromF32(coremath_cr_atan_bf16(bfloat.toF32(@truncate(bits))));
}

pub fn cr_sin_bf16(bits: u32) callconv(.c) u32 {
    return bfloat.fromF32(coremath_cr_sin_bf16(bfloat.toF32(@truncate(bits))));
}

pub fn cr_cos_bf16(bits: u32) callconv(.c) u32 {
    return bfloat.fromF32(coremath_cr_cos_bf16(bfloat.toF32(@truncate(bits))));
}

pub fn cr_tan_bf16(bits: u32) callconv(.c) u32 {
    return bfloat.fromF32(coremath_cr_tan_bf16(bfloat.toF32(@truncate(bits))));
}

pub fn cr_exp_bf16(bits: u32) callconv(.c) u32 {
    return bfloat.fromF32(coremath_cr_exp_bf16(bfloat.toF32(@truncate(bits))));
}

pub fn cr_log_bf16(bits: u32) callconv(.c) u32 {
    return bfloat.fromF32(coremath_cr_log_bf16(bfloat.toF32(@truncate(bits))));
}

pub fn cr_hypot_bf16(x: u32, y: u32) callconv(.c) u32 {
    return bfloat.fromFloat(coremath_cr_hypot_bf16(bfloat.toF32(@truncate(x)), bfloat.toF32(@truncate(y))));
}

pub fn cr_pow_bf16(base: u32, exponent: u32) callconv(.c) u32 {
    return bfloat.fromFloat(coremath_cr_pow_bf16(bfloat.toF32(@truncate(base)), bfloat.toF32(@truncate(exponent))));
}

pub fn cr_atan2_bf16(y: u32, x: u32) callconv(.c) u32 {
    return bfloat.fromFloat(coremath_cr_atan2_bf16(bfloat.toF32(@truncate(y)), bfloat.toF32(@truncate(x))));
}

pub fn cr_atan2pi_bf16(y: u32, x: u32) callconv(.c) u32 {
    return bfloat.fromFloat(coremath_cr_atan2pi_bf16(bfloat.toF32(@truncate(y)), bfloat.toF32(@truncate(x))));
}

pub fn cr_cbrt_bf16(bits: u32) callconv(.c) u32 {
    return bfloat.fromF32(coremath_cr_cbrt_bf16(bfloat.toF32(@truncate(bits))));
}

pub fn cr_rsqrt_bf16(bits: u32) callconv(.c) u32 {
    return bfloat.fromF32(coremath_cr_rsqrt_bf16(bfloat.toF32(@truncate(bits))));
}

pub fn cr_exp2_bf16(bits: u32) callconv(.c) u32 {
    return bfloat.fromF32(coremath_cr_exp2_bf16(bfloat.toF32(@truncate(bits))));
}

pub fn cr_expm1_bf16(bits: u32) callconv(.c) u32 {
    return bfloat.fromF32(coremath_cr_expm1_bf16(bfloat.toF32(@truncate(bits))));
}

pub fn cr_log1p_bf16(bits: u32) callconv(.c) u32 {
    return bfloat.fromF32(coremath_cr_log1p_bf16(bfloat.toF32(@truncate(bits))));
}

pub fn cr_log2_bf16(bits: u32) callconv(.c) u32 {
    return bfloat.fromF32(coremath_cr_log2_bf16(bfloat.toF32(@truncate(bits))));
}

pub fn cr_log10_bf16(bits: u32) callconv(.c) u32 {
    return bfloat.fromF32(coremath_cr_log10_bf16(bfloat.toF32(@truncate(bits))));
}

pub fn cr_acosh_bf16(bits: u32) callconv(.c) u32 {
    return bfloat.fromF32(coremath_cr_acosh_bf16(bfloat.toF32(@truncate(bits))));
}

pub fn cr_asinh_bf16(bits: u32) callconv(.c) u32 {
    return bfloat.fromF32(coremath_cr_asinh_bf16(bfloat.toF32(@truncate(bits))));
}

pub fn cr_atanh_bf16(bits: u32) callconv(.c) u32 {
    return bfloat.fromF32(coremath_cr_atanh_bf16(bfloat.toF32(@truncate(bits))));
}

pub fn cr_cosh_bf16(bits: u32) callconv(.c) u32 {
    return bfloat.fromF32(coremath_cr_cosh_bf16(bfloat.toF32(@truncate(bits))));
}

pub fn cr_sinh_bf16(bits: u32) callconv(.c) u32 {
    return bfloat.fromF32(coremath_cr_sinh_bf16(bfloat.toF32(@truncate(bits))));
}

pub fn cr_tanh_bf16(bits: u32) callconv(.c) u32 {
    return bfloat.fromF32(coremath_cr_tanh_bf16(bfloat.toF32(@truncate(bits))));
}

pub fn cr_sinpi_bf16(bits: u32) callconv(.c) u32 {
    return bfloat.fromF32(coremath_cr_sinpi_bf16(bfloat.toF32(@truncate(bits))));
}

pub fn cr_cospi_bf16(bits: u32) callconv(.c) u32 {
    return bfloat.fromF32(coremath_cr_cospi_bf16(bfloat.toF32(@truncate(bits))));
}

pub fn cr_tanpi_bf16(bits: u32) callconv(.c) u32 {
    return bfloat.fromF32(coremath_cr_tanpi_bf16(bfloat.toF32(@truncate(bits))));
}

pub fn cr_asinpi_bf16(bits: u32) callconv(.c) u32 {
    return bfloat.fromF32(coremath_cr_asinpi_bf16(bfloat.toF32(@truncate(bits))));
}

pub fn cr_acospi_bf16(bits: u32) callconv(.c) u32 {
    return bfloat.fromF32(coremath_cr_acospi_bf16(bfloat.toF32(@truncate(bits))));
}

pub fn cr_atanpi_bf16(bits: u32) callconv(.c) u32 {
    return bfloat.fromF32(coremath_cr_atanpi_bf16(bfloat.toF32(@truncate(bits))));
}

pub fn cr_exp10_bf16(bits: u32) callconv(.c) u32 {
    return bfloat.fromF32(coremath_cr_exp10_bf16(bfloat.toF32(@truncate(bits))));
}

pub fn cr_exp2m1_bf16(bits: u32) callconv(.c) u32 {
    return bfloat.fromF32(coremath_cr_exp2m1_bf16(bfloat.toF32(@truncate(bits))));
}

pub fn cr_exp10m1_bf16(bits: u32) callconv(.c) u32 {
    return bfloat.fromF32(coremath_cr_exp10m1_bf16(bfloat.toF32(@truncate(bits))));
}

pub fn cr_log2p1_bf16(bits: u32) callconv(.c) u32 {
    return bfloat.fromF32(coremath_cr_log2p1_bf16(bfloat.toF32(@truncate(bits))));
}

pub fn cr_log10p1_bf16(bits: u32) callconv(.c) u32 {
    return bfloat.fromF32(coremath_cr_log10p1_bf16(bfloat.toF32(@truncate(bits))));
}

pub fn cr_erf_bf16(bits: u32) callconv(.c) u32 {
    return bfloat.fromFloat(coremath_cr_erf_bf16(bfloat.toF32(@truncate(bits))));
}

pub fn cr_erfc_bf16(bits: u32) callconv(.c) u32 {
    return bfloat.fromFloat(coremath_cr_erfc_bf16(bfloat.toF32(@truncate(bits))));
}

pub fn cr_lgamma_bf16(bits: u32) callconv(.c) u32 {
    return bfloat.fromFloat(coremath_cr_lgamma_bf16(bfloat.toF32(@truncate(bits))));
}

pub fn cr_tgamma_bf16(bits: u32) callconv(.c) u32 {
    return bfloat.fromFloat(coremath_cr_tgamma_bf16(bfloat.toF32(@truncate(bits))));
}

export fn cm_round_bfloat_carrier(value: f64) f32 {
    return bfloat.toF32(bfloat.fromFloat(value));
}

pub fn cr_compound_bf16(x: u32, y: u32) callconv(.c) u32 {
    return bfloat.fromF32(coremath_cr_compound_bf16(bfloat.toF32(@truncate(x)), bfloat.toF32(@truncate(y))));
}
