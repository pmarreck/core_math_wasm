const options = @import("options");
const std = @import("std");

comptime {
    _ = @import("wasm/ieee.zig");
    @setEvalBranchQuota(1000 + 32 * options.kernel_symbols.len);
    for (options.kernel_symbols) |symbol| {
        if (std.mem.eql(u8, symbol, "cr_atan2")) _ = @import("atan2-fallback.zig");
        if (std.mem.endsWith(u8, symbol, "_bf16")) _ = @import("wasm/small-kernels.zig");
    }
    for (options.support_symbols) |symbol| {
        if (std.mem.startsWith(u8, symbol, "cm_sincos")) _ = @import("sincos.zig");
        if (std.mem.eql(u8, symbol, "cm_binary128_buffer")) _ = @import("wasm/wide-kernels.zig");
        if (std.mem.eql(u8, symbol, "cm_binary80_buffer")) _ = @import("wasm/extended-kernels.zig");
        if (std.mem.eql(u8, symbol, "cm_fma32")) @export(&cm_fma32, .{ .name = symbol });
        if (std.mem.eql(u8, symbol, "cm_fma64")) @export(&cm_fma64, .{ .name = symbol });
    }
}

// These support exports exercise the same compiler-rt FMA lowering used by C.
// The deliberately unfused variant exists only in the negative-control package.
fn cm_fma32(a: f32, b: f32, c: f32) callconv(.c) f32 {
    @setFloatMode(.strict);
    if (options.broken_fma) return a * b + c;
    return @mulAdd(f32, a, b, c);
}

fn cm_fma64(a: f64, b: f64, c: f64) callconv(.c) f64 {
    @setFloatMode(.strict);
    if (options.broken_fma) return a * b + c;
    return @mulAdd(f64, a, b, c);
}
