const std = @import("std");
const p = @import("program.zig");
const stacks = @import("stack-types.zig");
const short = @import("short-float.zig");
const sincos = @import("../sincos.zig");
const link = @import("../wasm/kernel-link.zig");

pub const paired = sincos.evaluate;
pub const pairedShort = sincos.evaluateShort;

fn name(comptime precision: stacks.FloatPrecision, comptime op: p.Word) ?[]const u8 {
    const suffix = switch (precision) {
        .f64 => "",
        .f32 => "f",
        .b16 => "f16",
        .bf16 => "_bf16",
        .b80 => "l",
        .b128 => "q",
        else => unreachable,
    };
    return switch (op) {
        .sin32 => "cr_sinf",
        .cos32 => "cr_cosf",
        .exp32 => "cr_expf",
        .log32, .prng_exp, .csprng_exp => "cr_logf",
        .atan2_nan => "cr_atan2" ++ suffix,
        .atan2pi_nan => "cr_atan2pi" ++ suffix,
        .sqrt => switch (precision) {
            .f32, .f64, .b80 => null,
            else => "cr_sqrt" ++ suffix,
        },
        .sin,
        .cos,
        .tan,
        .exp,
        .log,
        .acos,
        .asin,
        .atan,
        .atan2,
        .sincos,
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
        .atan2pi,
        .exp10,
        .exp2m1,
        .exp10m1,
        .log2p1,
        .log10p1,
        .erf,
        .erfc,
        .lgamma,
        .tgamma,
        .hypot,
        .pow,
        .compound,
        => "cr_" ++ @tagName(op) ++ suffix,
        else => null,
    };
}

fn availability(comptime precision: stacks.FloatPrecision) std.EnumArray(p.Word, bool) {
    @setEvalBranchQuota(500_000);
    var table: std.EnumArray(p.Word, bool) = .initFill(true);
    for (std.enums.values(p.Word)) |op| {
        if (name(precision, op)) |symbol| table.set(op, link.has(symbol));
    }
    return table;
}

pub fn supports(program: *const p.Program) bool {
    const table = switch (program.types.precision) {
        inline .f64, .f32, .b16, .bf16, .b80, .b128 => |fixed| comptime availability(fixed),
        else => unreachable,
    };
    for (program.instructions[0..program.count]) |instruction| {
        if (instruction == .word and !table.get(instruction.word)) return false;
    }
    return true;
}

pub inline fn log32(value: f32) f32 {
    return link.call("cr_logf", fn (f32) callconv(.c) f32, .{value});
}

pub inline fn unaryBfloat16(op: p.Word, bits: u16) u16 {
    return unaryShort(.bf16, op, bits);
}

pub inline fn unaryBinary16(op: p.Word, bits: u16) u16 {
    return unaryShort(.b16, op, bits);
}

inline fn unaryShort(comptime precision: stacks.FloatPrecision, op: p.Word, bits: u16) u16 {
    return switch (op) {
        inline .sin,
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
        => |word| @intCast(link.call(name(precision, word).?, fn (u32) callconv(.c) u32, .{bits})),
        else => unreachable,
    };
}

pub inline fn binaryShort(format: short.Format, op: p.Word, a: u16, b: u16) u16 {
    const Signature = fn (u32, u32) callconv(.c) u32;
    return switch (op) {
        inline .hypot, .pow, .compound, .atan2, .atan2_nan, .atan2pi, .atan2pi_nan => |word| @intCast(
            if (format == .b16) link.call(name(.b16, word).?, Signature, .{ a, b }) else link.call(name(.bf16, word).?, Signature, .{ a, b }),
        ),
        else => unreachable,
    };
}

pub inline fn binary(comptime Float: type, op: p.Word, a: Float, b: Float) Float {
    const precision: stacks.FloatPrecision = if (Float == f32) .f32 else .f64;
    return switch (op) {
        .compound => if (Float == f32) link.call("cr_compoundf", fn (f32, f32) callconv(.c) f32, .{ a, b }) else unreachable,
        inline .atan2, .atan2_nan, .atan2pi, .atan2pi_nan, .hypot, .pow => |word| link.call(name(precision, word).?, fn (Float, Float) callconv(.c) Float, .{ a, b }),
        else => unreachable,
    };
}

pub inline fn unary(comptime Float: type, op: p.Word, value: Float) Float {
    const precision: stacks.FloatPrecision = if (Float == f32) .f32 else .f64;
    return switch (op) {
        inline .sin32, .cos32, .exp32, .log32 => |word| @floatCast(link.call(name(.f32, word).?, fn (f32) callconv(.c) f32, .{@as(f32, @floatCast(value))})),
        inline .sin,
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
        => |word| link.call(name(precision, word).?, fn (Float) callconv(.c) Float, .{value}),
        else => unreachable,
    };
}
