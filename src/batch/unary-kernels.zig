const std = @import("std");
const p = @import("program.zig");
const kernels = @import("kernels.zig");
const small_kernels = @import("../wasm/small-kernels.zig");
const wide_kernels = @import("../wasm/wide-kernels.zig");
const extended_kernels = @import("../wasm/extended-kernels.zig");
const directed = @import("../wasm/directed-rounding.zig");
const c_rounding = @import("options").c_rounding;

pub fn apply(comptime Float: type, self: anytype, op: p.Word) p.Status {
    @setFloatMode(.strict);
    switch (op) {
        .sqrt => {
            if (self.nf == 0) return .underflow;
            const value = &self.floats[self.nf - 1];
            value.* = if (Float == f128)
                wide_kernels.sqrt(value.*)
            else if (Float == u16)
                small_kernels.sqrt(self.short_format, value.*)
            else if (c_rounding and Float == f32)
                directed.cm_sqrt_f32(value.*)
            else
                @sqrt(value.*);
        },
        .sin,
        .cos,
        .tan,
        .exp,
        .log,
        .acos,
        .asin,
        .atan,
        .cbrt,
        .rsqrt,
        .exp2,
        .expm1,
        .log1p,
        .log2,
        .log10,
        .acosh,
        .asinh,
        .atanh,
        .cosh,
        .sinh,
        .tanh,
        .sinpi,
        .cospi,
        .tanpi,
        .asinpi,
        .acospi,
        .atanpi,
        .exp10,
        .exp2m1,
        .exp10m1,
        .log2p1,
        .log10p1,
        .erf,
        .erfc,
        .lgamma,
        .tgamma,
        => {
            if (Float == f80) switch (op) {
                .cbrt, .rsqrt, .exp, .exp2, .log2 => {},
                else => return .arg_type,
            };
            if (Float == f128) switch (op) {
                .cbrt, .rsqrt, .exp, .exp2, .exp10, .expm1, .log, .sin, .cos, .tan, .asin, .acos, .atan => {},
                else => return .arg_type,
            };
            if (self.nf == 0) return .underflow;
            const value = &self.floats[self.nf - 1];
            const result = if (Float == f80)
                switch (op) {
                    .rsqrt => extended_kernels.rsqrt(value.*),
                    .cbrt => extended_kernels.cbrt(value.*),
                    .exp => extended_kernels.exp(value.*),
                    .exp2 => extended_kernels.exp2(value.*),
                    .log2 => extended_kernels.log2(value.*),
                    else => unreachable,
                }
            else if (Float == f128)
                switch (op) {
                    .cbrt => wide_kernels.cbrt(value.*),
                    .rsqrt => wide_kernels.rsqrt(value.*),
                    .exp => wide_kernels.exp(value.*),
                    .exp2 => wide_kernels.exp2(value.*),
                    .exp10 => wide_kernels.exp10(value.*),
                    .expm1 => wide_kernels.expm1(value.*),
                    .log => wide_kernels.log(value.*),
                    .asin => wide_kernels.asin(value.*),
                    .acos => wide_kernels.acos(value.*),
                    .atan => wide_kernels.atan(value.*),
                    .sin => wide_kernels.sin(value.*),
                    .cos => wide_kernels.cos(value.*),
                    .tan => wide_kernels.tan(value.*),
                    else => unreachable,
                }
            else if (Float == u16)
                (if (self.short_format == .b16) kernels.unaryBinary16(op, value.*) else kernels.unaryBfloat16(op, value.*))
            else
                kernels.unary(Float, op, value.*);
            if (Float == f128 and op == .tan and std.math.isNan(result) and std.math.isFinite(value.*))
                return .unresolved_rounding;
            value.* = result;
        },
        else => unreachable,
    }
    return .ok;
}
