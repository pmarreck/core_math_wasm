const std = @import("std");
const options = @import("options");

const infinity: u32 = 0x7f80_0000;
const quiet_bit: u32 = 0x0040_0000;
const sign_bit: u32 = 0x8000_0000;
const one: u32 = 0x3f80_0000;

var pair_buffer: [2]u32 = undefined;

fn cm_sincos32_buffer() callconv(.c) usize {
    return @intFromPtr(&pair_buffer);
}

comptime {
    @setEvalBranchQuota(100_000);
    if (!options.batch) @export(&cm_sincos32_buffer, .{ .name = "cm_sincos32_buffer" });
    for (options.directed_symbols, options.raw_symbols, options.kernel_arity, options.kernel_results) |symbol, raw, arity, results| {
        const adapter = Adapter(symbol);
        if (results == 2) @export(&adapter.paired, .{ .name = raw }) else if (arity == 2)
            @export(&adapter.binary, .{ .name = raw })
        else
            @export(&adapter.unary, .{ .name = raw });
    }
}

fn isNaN(bits: u32) bool {
    return bits & ~sign_bit > infinity;
}

fn signaling(bits: u32) bool {
    return isNaN(bits) and bits & quiet_bit == 0;
}

fn matches(comptime symbol: []const u8, comptime names: []const []const u8) bool {
    for (names) |name| if (std.mem.eql(u8, symbol, name)) return true;
    return false;
}

// Reproduce the pinned Linux amd64 encodings for domain errors. Wasm engines
// may select a different NaN encoding for an invalid floating operation.
fn domainResult(comptime symbol: []const u8, bits: u32) u32 {
    if (!isNaN(bits)) return bits;
    if (comptime matches(symbol, &.{
        "cr_sinf",   "cr_cosf", "cr_logf",    "cr_acosf",   "cr_asinf",    "cr_atanhf",  "cr_log1pf",    "cr_log2f",
        "cr_log10f", "cr_powf", "cr_sincosf", "cr_log2p1f", "cr_log10p1f", "cr_tgammaf", "cr_compoundf",
    })) return 0xffc0_0000;
    if (comptime matches(symbol, &.{ "cr_tanf", "cr_rsqrtf", "cr_acoshf", "cr_sinpif", "cr_cospif", "cr_tanpif" }))
        return 0x7fc0_0000;
    if (comptime matches(symbol, &.{ "cr_asinpif", "cr_acospif" })) return 0x7fc0_0001;
    return bits;
}

fn binaryNaN(comptime symbol: []const u8, left: u32, right: u32) u32 {
    const prefer_left = (if (isNaN(left)) left else right) | quiet_bit;
    if (comptime matches(symbol, &.{ "cr_atan2f", "cr_atan2pif" })) return prefer_left;
    if (comptime matches(symbol, &.{"cr_hypotf"})) {
        if (signaling(left) or signaling(right)) return prefer_left;
        if (left & ~sign_bit == infinity or right & ~sign_bit == infinity) return infinity;
        return (if (isNaN(right)) right else left) & ~sign_bit;
    }
    if (signaling(left) or signaling(right)) return prefer_left;
    if (right & ~sign_bit == 0) return one;
    if (comptime matches(symbol, &.{"cr_powf"})) {
        if (left == one) return one;
    } else if (comptime matches(symbol, &.{"cr_compoundf"})) {
        if (left & ~sign_bit == 0) return one;
    } else {
        @compileError("missing binary NaN rule for " ++ symbol);
    }
    return prefer_left;
}

fn Adapter(comptime symbol: []const u8) type {
    return struct {
        fn unary(bits: u32) callconv(.c) u32 {
            if (isNaN(bits)) return bits | quiet_bit;
            const kernel = @extern(*const fn (f32) callconv(.c) f32, .{ .name = symbol });
            return domainResult(symbol, @bitCast(kernel(@bitCast(bits))));
        }

        fn binary(left: u32, right: u32) callconv(.c) u32 {
            if (isNaN(left) or isNaN(right)) return binaryNaN(symbol, left, right);
            const kernel = @extern(*const fn (f32, f32) callconv(.c) f32, .{ .name = symbol });
            return domainResult(symbol, @bitCast(kernel(@bitCast(left), @bitCast(right))));
        }

        fn paired(bits: u32, sine: *u32, cosine: *u32) callconv(.c) void {
            if (isNaN(bits)) {
                sine.* = bits | quiet_bit;
                cosine.* = sine.*;
                return;
            }
            const kernel = @extern(*const fn (f32, *f32, *f32) callconv(.c) void, .{ .name = symbol });
            kernel(@bitCast(bits), @ptrCast(sine), @ptrCast(cosine));
            sine.* = domainResult(symbol, sine.*);
            cosine.* = domainResult(symbol, cosine.*);
        }
    };
}
