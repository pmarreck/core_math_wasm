const std = @import("std");
const Word = @import("word.zig").Word;
const Writer = @import("wasm-writer.zig").Writer;
const wasm = std.wasm;

pub fn simd(w: *Writer, op: wasm.SimdOpcode) void {
    w.reference(.simd_prefix, @backingInt(op));
}

pub fn memarg(w: *Writer, alignment: u8, offset: usize) void {
    w.byte(alignment);
    w.uint(offset);
}

pub fn constant(w: *Writer, value: f64, wide: bool, vector: bool) void {
    if (wide) {
        w.f64Constant(value);
    } else {
        var encoded: [4]u8 = undefined;
        const bits: u32 = if (std.math.isNan(value)) 0x7fc00000 else @bitCast(@as(f32, @floatCast(value)));
        std.mem.writeInt(u32, &encoded, bits, .little);
        w.op(.f32_const);
        w.put(&encoded);
    }
    if (vector) simd(w, if (wide) .f64x2_splat else .f32x4_splat);
}

pub fn floatArithmetic(w: *Writer, op: Word, wide: bool, vector: bool) void {
    if (vector) {
        simd(w, switch (op) {
            .fadd => if (wide) .f64x2_add else .f32x4_add,
            .fsub => if (wide) .f64x2_sub else .f32x4_sub,
            .fmul => if (wide) .f64x2_mul else .f32x4_mul,
            .fdiv => if (wide) .f64x2_div else .f32x4_div,
            .sqrt => if (wide) .f64x2_sqrt else .f32x4_sqrt,
            else => unreachable,
        });
    } else w.op(switch (op) {
        .fadd => if (wide) .f64_add else .f32_add,
        .fsub => if (wide) .f64_sub else .f32_sub,
        .fmul => if (wide) .f64_mul else .f32_mul,
        .fdiv => if (wide) .f64_div else .f32_div,
        .sqrt => if (wide) .f64_sqrt else .f32_sqrt,
        else => unreachable,
    });
}
