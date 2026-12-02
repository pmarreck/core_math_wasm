const short = @import("batch/short-float.zig");
const bfloat = @import("batch/bfloat.zig");
const options = @import("options");
const std = @import("std");
const link = @import("wasm/kernel-link.zig");

extern fn coremath_cr_sincos_bf16(f32, *f32, *f32) void;

var results64: [2]f64 = undefined;
var results32: [2]f32 = undefined;
var results16: [2]u16 = undefined;

export fn cm_sincos64_buffer() usize {
    return @intFromPtr(&results64);
}

export fn cm_sincos32_buffer() usize {
    return @intFromPtr(&results32);
}

export fn cm_sincos16_buffer() usize {
    return @intFromPtr(&results16);
}

comptime {
    @setEvalBranchQuota(1000 + 32 * options.kernel_symbols.len);
    for (options.kernel_symbols) |symbol| {
        if (std.mem.eql(u8, symbol, "cr_sincos_bf16")) @export(&cr_sincos_bf16, .{ .name = symbol });
    }
}

fn cr_sincos_bf16(bits: u32, sine: *u16, cosine: *u16) callconv(.c) void {
    var s: f32 = undefined;
    var c: f32 = undefined;
    coremath_cr_sincos_bf16(bfloat.toF32(@truncate(bits)), &s, &c);
    sine.* = bfloat.fromF32(s);
    cosine.* = bfloat.fromF32(c);
}

pub fn evaluate(comptime Float: type, angle: Float, sine: *Float, cosine: *Float) void {
    link.call(if (Float == f32) "cr_sincosf" else "cr_sincos", fn (Float, *Float, *Float) callconv(.c) void, .{ angle, sine, cosine });
}

pub fn evaluateShort(format: short.Format, angle: u16, sine: *u16, cosine: *u16) void {
    if (format == .b16) {
        link.call("cr_sincosf16", fn (u32, *u16, *u16) callconv(.c) void, .{ angle, sine, cosine });
    } else if (comptime link.has("cr_sincos_bf16")) {
        cr_sincos_bf16(angle, sine, cosine);
    } else unreachable;
}
