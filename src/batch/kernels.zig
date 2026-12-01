const p = @import("program.zig");
const sincos = @import("../sincos.zig");
const short = @import("short-float.zig");

extern fn cr_sinf(f32) f32;
extern fn cr_cosf(f32) f32;
extern fn cr_expf(f32) f32;
extern fn cr_logf(f32) f32;
extern fn cr_atan2(f64, f64) f64;
extern fn cr_sin(f64) f64;
extern fn cr_cos(f64) f64;
extern fn cr_acos(f64) f64;
extern fn cr_asin(f64) f64;
extern fn cr_atan(f64) f64;
extern fn cr_tan(f64) f64;
extern fn cr_cbrt(f64) f64;
extern fn cr_rsqrt(f64) f64;
extern fn cr_hypot(f64, f64) f64;
extern fn cr_pow(f64, f64) f64;
extern fn cr_atan2f(f32, f32) f32;
extern fn cr_hypotf(f32, f32) f32;
extern fn cr_powf(f32, f32) f32;
extern fn cr_acosf(f32) f32;
extern fn cr_asinf(f32) f32;
extern fn cr_atanf(f32) f32;
extern fn cr_tanf(f32) f32;
extern fn cr_cbrtf(f32) f32;
extern fn cr_rsqrtf(f32) f32;
extern fn cr_log10f(f32) f32;
extern fn cr_exp(f64) f64;
extern fn cr_exp2(f64) f64;
extern fn cr_expm1(f64) f64;
extern fn cr_log(f64) f64;
extern fn cr_log2(f64) f64;
extern fn cr_log10(f64) f64;
extern fn cr_log1p(f64) f64;
extern fn cr_exp2f(f32) f32;
extern fn cr_expm1f(f32) f32;
extern fn cr_log2f(f32) f32;
extern fn cr_log1pf(f32) f32;
extern fn cr_acoshf(f32) f32;
extern fn cr_asinhf(f32) f32;
extern fn cr_atanhf(f32) f32;
extern fn cr_coshf(f32) f32;
extern fn cr_sinhf(f32) f32;
extern fn cr_tanhf(f32) f32;
extern fn cr_erff(f32) f32;
extern fn cr_erfcf(f32) f32;
extern fn cr_exp10f(f32) f32;
extern fn cr_exp2m1f(f32) f32;
extern fn cr_exp10m1f(f32) f32;
extern fn cr_log2p1f(f32) f32;
extern fn cr_log10p1f(f32) f32;
extern fn cr_acosh(f64) f64;
extern fn cr_asinh(f64) f64;
extern fn cr_atanh(f64) f64;
extern fn cr_cosh(f64) f64;
extern fn cr_sinh(f64) f64;
extern fn cr_tanh(f64) f64;
extern fn cr_erf(f64) f64;
extern fn cr_exp10(f64) f64;
extern fn cr_erfc(f64) f64;
extern fn cr_exp2m1(f64) f64;
extern fn cr_exp10m1(f64) f64;
extern fn cr_log2p1(f64) f64;
extern fn cr_log10p1(f64) f64;
extern fn cr_sinpif(f32) f32;
extern fn cr_cospif(f32) f32;
extern fn cr_tanpif(f32) f32;
extern fn cr_asinpif(f32) f32;
extern fn cr_acospif(f32) f32;
extern fn cr_atanpif(f32) f32;
extern fn cr_sinpi(f64) f64;
extern fn cr_cospi(f64) f64;
extern fn cr_tanpi(f64) f64;
extern fn cr_asinpi(f64) f64;
extern fn cr_acospi(f64) f64;
extern fn cr_atanpi(f64) f64;
extern fn cr_lgammaf(f32) f32;
extern fn cr_tgammaf(f32) f32;
extern fn cr_lgamma(f64) f64;
extern fn cr_tgamma(f64) f64;
extern fn cr_atan2pif(f32, f32) f32;
extern fn cr_atan2pi(f64, f64) f64;
extern fn cr_compoundf(f32, f32) f32;
extern fn cr_sinf16(u32) u32;
extern fn cr_cosf16(u32) u32;
extern fn cr_tanf16(u32) u32;
extern fn cr_asinf16(u32) u32;
extern fn cr_acosf16(u32) u32;
extern fn cr_atanf16(u32) u32;
extern fn cr_expf16(u32) u32;
extern fn cr_logf16(u32) u32;
extern fn cr_cbrtf16(u32) u32;
extern fn cr_rsqrtf16(u32) u32;
extern fn cr_exp2f16(u32) u32;
extern fn cr_expm1f16(u32) u32;
extern fn cr_log1pf16(u32) u32;
extern fn cr_log2f16(u32) u32;
extern fn cr_log10f16(u32) u32;
extern fn cr_acoshf16(u32) u32;
extern fn cr_asinhf16(u32) u32;
extern fn cr_atanhf16(u32) u32;
extern fn cr_coshf16(u32) u32;
extern fn cr_sinhf16(u32) u32;
extern fn cr_tanhf16(u32) u32;
extern fn cr_sinpif16(u32) u32;
extern fn cr_cospif16(u32) u32;
extern fn cr_tanpif16(u32) u32;
extern fn cr_asinpif16(u32) u32;
extern fn cr_acospif16(u32) u32;
extern fn cr_atanpif16(u32) u32;
extern fn cr_exp10f16(u32) u32;
extern fn cr_exp2m1f16(u32) u32;
extern fn cr_exp10m1f16(u32) u32;
extern fn cr_log2p1f16(u32) u32;
extern fn cr_log10p1f16(u32) u32;
extern fn cr_erff16(u32) u32;
extern fn cr_erfcf16(u32) u32;
extern fn cr_lgammaf16(u32) u32;
extern fn cr_tgammaf16(u32) u32;
extern fn cr_hypotf16(u32, u32) u32;
extern fn cr_powf16(u32, u32) u32;
extern fn cr_atan2f16(u32, u32) u32;
extern fn cr_atan2pif16(u32, u32) u32;
extern fn cr_compoundf16(u32, u32) u32;
extern fn cr_asin_bf16(u32) u32;
extern fn cr_acos_bf16(u32) u32;
extern fn cr_atan_bf16(u32) u32;
extern fn cr_sin_bf16(u32) u32;
extern fn cr_cos_bf16(u32) u32;
extern fn cr_tan_bf16(u32) u32;
extern fn cr_exp_bf16(u32) u32;
extern fn cr_log_bf16(u32) u32;
extern fn cr_cbrt_bf16(u32) u32;
extern fn cr_rsqrt_bf16(u32) u32;
extern fn cr_exp2_bf16(u32) u32;
extern fn cr_expm1_bf16(u32) u32;
extern fn cr_log1p_bf16(u32) u32;
extern fn cr_log2_bf16(u32) u32;
extern fn cr_log10_bf16(u32) u32;
extern fn cr_acosh_bf16(u32) u32;
extern fn cr_asinh_bf16(u32) u32;
extern fn cr_atanh_bf16(u32) u32;
extern fn cr_cosh_bf16(u32) u32;
extern fn cr_sinh_bf16(u32) u32;
extern fn cr_tanh_bf16(u32) u32;
extern fn cr_sinpi_bf16(u32) u32;
extern fn cr_cospi_bf16(u32) u32;
extern fn cr_tanpi_bf16(u32) u32;
extern fn cr_asinpi_bf16(u32) u32;
extern fn cr_acospi_bf16(u32) u32;
extern fn cr_atanpi_bf16(u32) u32;
extern fn cr_exp10_bf16(u32) u32;
extern fn cr_exp2m1_bf16(u32) u32;
extern fn cr_exp10m1_bf16(u32) u32;
extern fn cr_log2p1_bf16(u32) u32;
extern fn cr_log10p1_bf16(u32) u32;
extern fn cr_erf_bf16(u32) u32;
extern fn cr_erfc_bf16(u32) u32;
extern fn cr_lgamma_bf16(u32) u32;
extern fn cr_tgamma_bf16(u32) u32;
extern fn cr_hypot_bf16(u32, u32) u32;
extern fn cr_pow_bf16(u32, u32) u32;
extern fn cr_atan2_bf16(u32, u32) u32;
extern fn cr_atan2pi_bf16(u32, u32) u32;
extern fn cr_compound_bf16(u32, u32) u32;

pub const log32 = cr_logf;
pub const paired = sincos.evaluate;
pub const pairedShort = sincos.evaluateShort;

pub inline fn unaryBfloat16(op: p.Word, bits: u16) u16 {
    return @intCast(switch (op) {
        .asin => cr_asin_bf16(bits),
        .acos => cr_acos_bf16(bits),
        .atan => cr_atan_bf16(bits),
        .sin => cr_sin_bf16(bits),
        .cos => cr_cos_bf16(bits),
        .tan => cr_tan_bf16(bits),
        .exp => cr_exp_bf16(bits),
        .log => cr_log_bf16(bits),
        .cbrt => cr_cbrt_bf16(bits),
        .rsqrt => cr_rsqrt_bf16(bits),
        .exp2 => cr_exp2_bf16(bits),
        .expm1 => cr_expm1_bf16(bits),
        .log1p => cr_log1p_bf16(bits),
        .log2 => cr_log2_bf16(bits),
        .log10 => cr_log10_bf16(bits),
        .acosh => cr_acosh_bf16(bits),
        .asinh => cr_asinh_bf16(bits),
        .atanh => cr_atanh_bf16(bits),
        .cosh => cr_cosh_bf16(bits),
        .sinh => cr_sinh_bf16(bits),
        .tanh => cr_tanh_bf16(bits),
        .sinpi => cr_sinpi_bf16(bits),
        .cospi => cr_cospi_bf16(bits),
        .tanpi => cr_tanpi_bf16(bits),
        .asinpi => cr_asinpi_bf16(bits),
        .acospi => cr_acospi_bf16(bits),
        .atanpi => cr_atanpi_bf16(bits),
        .exp10 => cr_exp10_bf16(bits),
        .exp2m1 => cr_exp2m1_bf16(bits),
        .exp10m1 => cr_exp10m1_bf16(bits),
        .log2p1 => cr_log2p1_bf16(bits),
        .log10p1 => cr_log10p1_bf16(bits),
        .erf => cr_erf_bf16(bits),
        .erfc => cr_erfc_bf16(bits),
        .lgamma => cr_lgamma_bf16(bits),
        .tgamma => cr_tgamma_bf16(bits),
        else => unreachable,
    });
}

pub inline fn unaryBinary16(op: p.Word, bits: u16) u16 {
    return @intCast(switch (op) {
        .sin => cr_sinf16(bits),
        .cos => cr_cosf16(bits),
        .tan => cr_tanf16(bits),
        .asin => cr_asinf16(bits),
        .acos => cr_acosf16(bits),
        .atan => cr_atanf16(bits),
        .exp => cr_expf16(bits),
        .log => cr_logf16(bits),
        .cbrt => cr_cbrtf16(bits),
        .rsqrt => cr_rsqrtf16(bits),
        .exp2 => cr_exp2f16(bits),
        .expm1 => cr_expm1f16(bits),
        .log1p => cr_log1pf16(bits),
        .log2 => cr_log2f16(bits),
        .log10 => cr_log10f16(bits),
        .acosh => cr_acoshf16(bits),
        .asinh => cr_asinhf16(bits),
        .atanh => cr_atanhf16(bits),
        .cosh => cr_coshf16(bits),
        .sinh => cr_sinhf16(bits),
        .tanh => cr_tanhf16(bits),
        .sinpi => cr_sinpif16(bits),
        .cospi => cr_cospif16(bits),
        .tanpi => cr_tanpif16(bits),
        .asinpi => cr_asinpif16(bits),
        .acospi => cr_acospif16(bits),
        .atanpi => cr_atanpif16(bits),
        .exp10 => cr_exp10f16(bits),
        .exp2m1 => cr_exp2m1f16(bits),
        .exp10m1 => cr_exp10m1f16(bits),
        .log2p1 => cr_log2p1f16(bits),
        .log10p1 => cr_log10p1f16(bits),
        .erf => cr_erff16(bits),
        .erfc => cr_erfcf16(bits),
        .lgamma => cr_lgammaf16(bits),
        .tgamma => cr_tgammaf16(bits),
        else => unreachable,
    });
}

pub inline fn binaryShort(format: short.Format, op: p.Word, a: u16, b: u16) u16 {
    return @intCast(switch (op) {
        .hypot => if (format == .b16) cr_hypotf16(a, b) else cr_hypot_bf16(a, b),
        .pow => if (format == .b16) cr_powf16(a, b) else cr_pow_bf16(a, b),
        .compound => if (format == .b16) cr_compoundf16(a, b) else cr_compound_bf16(a, b),
        .atan2, .atan2_nan => if (format == .b16) cr_atan2f16(a, b) else cr_atan2_bf16(a, b),
        .atan2pi, .atan2pi_nan => if (format == .b16) cr_atan2pif16(a, b) else cr_atan2pi_bf16(a, b),
        else => unreachable,
    });
}

pub inline fn binary(comptime Float: type, op: p.Word, a: Float, b: Float) Float {
    return switch (op) {
        .atan2, .atan2_nan => if (Float == f32) cr_atan2f(a, b) else cr_atan2(a, b),
        .atan2pi, .atan2pi_nan => if (Float == f32) cr_atan2pif(a, b) else cr_atan2pi(a, b),
        .compound => if (Float == f32) cr_compoundf(a, b) else unreachable,
        .hypot => if (Float == f32) cr_hypotf(a, b) else cr_hypot(a, b),
        .pow => if (Float == f32) cr_powf(a, b) else cr_pow(a, b),
        else => unreachable,
    };
}

pub inline fn unary(comptime Float: type, op: p.Word, value: Float) Float {
    return switch (op) {
        .sin32 => @floatCast(cr_sinf(@floatCast(value))),
        .cos32 => @floatCast(cr_cosf(@floatCast(value))),
        .exp32 => @floatCast(cr_expf(@floatCast(value))),
        .log32 => @floatCast(cr_logf(@floatCast(value))),
        .sin => if (Float == f32) cr_sinf(value) else cr_sin(value),
        .cos => if (Float == f32) cr_cosf(value) else cr_cos(value),
        .acos => if (Float == f32) cr_acosf(value) else cr_acos(value),
        .asin => if (Float == f32) cr_asinf(value) else cr_asin(value),
        .atan => if (Float == f32) cr_atanf(value) else cr_atan(value),
        .exp => if (Float == f32) cr_expf(value) else cr_exp(value),
        .exp2 => if (Float == f32) cr_exp2f(value) else cr_exp2(value),
        .expm1 => if (Float == f32) cr_expm1f(value) else cr_expm1(value),
        .log => if (Float == f32) cr_logf(value) else cr_log(value),
        .log2 => if (Float == f32) cr_log2f(value) else cr_log2(value),
        .log1p => if (Float == f32) cr_log1pf(value) else cr_log1p(value),
        .log10 => if (Float == f32) cr_log10f(value) else cr_log10(value),
        .tan => if (Float == f32) cr_tanf(value) else cr_tan(value),
        .cbrt => if (Float == f32) cr_cbrtf(value) else cr_cbrt(value),
        .rsqrt => if (Float == f32) cr_rsqrtf(value) else cr_rsqrt(value),
        .acosh => if (Float == f32) cr_acoshf(value) else cr_acosh(value),
        .asinh => if (Float == f32) cr_asinhf(value) else cr_asinh(value),
        .atanh => if (Float == f32) cr_atanhf(value) else cr_atanh(value),
        .cosh => if (Float == f32) cr_coshf(value) else cr_cosh(value),
        .sinh => if (Float == f32) cr_sinhf(value) else cr_sinh(value),
        .tanh => if (Float == f32) cr_tanhf(value) else cr_tanh(value),
        .erf => if (Float == f32) cr_erff(value) else cr_erf(value),
        .exp10 => if (Float == f32) cr_exp10f(value) else cr_exp10(value),
        .erfc => if (Float == f32) cr_erfcf(value) else cr_erfc(value),
        .exp2m1 => if (Float == f32) cr_exp2m1f(value) else cr_exp2m1(value),
        .exp10m1 => if (Float == f32) cr_exp10m1f(value) else cr_exp10m1(value),
        .log2p1 => if (Float == f32) cr_log2p1f(value) else cr_log2p1(value),
        .log10p1 => if (Float == f32) cr_log10p1f(value) else cr_log10p1(value),
        .sinpi => if (Float == f32) cr_sinpif(value) else cr_sinpi(value),
        .cospi => if (Float == f32) cr_cospif(value) else cr_cospi(value),
        .tanpi => if (Float == f32) cr_tanpif(value) else cr_tanpi(value),
        .asinpi => if (Float == f32) cr_asinpif(value) else cr_asinpi(value),
        .acospi => if (Float == f32) cr_acospif(value) else cr_acospi(value),
        .atanpi => if (Float == f32) cr_atanpif(value) else cr_atanpi(value),
        .lgamma => if (Float == f32) cr_lgammaf(value) else cr_lgamma(value),
        .tgamma => if (Float == f32) cr_tgammaf(value) else cr_tgamma(value),
        else => unreachable,
    };
}
