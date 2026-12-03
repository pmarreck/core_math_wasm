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

pub fn wrappingArithmetic(w: *Writer, op: Word, narrow: bool, vector: bool) void {
    if (vector) {
        simd(w, switch (op) {
            .wrap_add => .i64x2_add,
            .wrap_sub => .i64x2_sub,
            .wrap_mul => .i64x2_mul,
            else => unreachable,
        });
    } else w.op(switch (op) {
        .wrap_add => if (narrow) .i32_add else .i64_add,
        .wrap_sub => if (narrow) .i32_sub else .i64_sub,
        .wrap_mul => if (narrow) .i32_mul else .i64_mul,
        else => unreachable,
    });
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
            .fneg => if (wide) .f64x2_neg else .f32x4_neg,
            .fabs => if (wide) .f64x2_abs else .f32x4_abs,
            .fmin => if (wide) .f64x2_min else .f32x4_min,
            .fmax => if (wide) .f64x2_max else .f32x4_max,
            .floor => if (wide) .f64x2_floor else .f32x4_floor,
            .ceil => if (wide) .f64x2_ceil else .f32x4_ceil,
            .ftrunc => if (wide) .f64x2_trunc else .f32x4_trunc,
            .fnearest => if (wide) .f64x2_nearest else .f32x4_nearest,
            else => unreachable,
        });
    } else w.op(switch (op) {
        .fadd => if (wide) .f64_add else .f32_add,
        .fsub => if (wide) .f64_sub else .f32_sub,
        .fmul => if (wide) .f64_mul else .f32_mul,
        .fdiv => if (wide) .f64_div else .f32_div,
        .sqrt => if (wide) .f64_sqrt else .f32_sqrt,
        .fneg => if (wide) .f64_neg else .f32_neg,
        .fabs => if (wide) .f64_abs else .f32_abs,
        .fmin => if (wide) .f64_min else .f32_min,
        .fmax => if (wide) .f64_max else .f32_max,
        .floor => if (wide) .f64_floor else .f32_floor,
        .ceil => if (wide) .f64_ceil else .f32_ceil,
        .ftrunc => if (wide) .f64_trunc else .f32_trunc,
        .fnearest => if (wide) .f64_nearest else .f32_nearest,
        else => unreachable,
    });
}

pub fn compare(w: *Writer, op: Word, wide: bool, vector: bool) void {
    if (vector) {
        simd(w, switch (op) {
            .@"f<" => if (wide) .f64x2_lt else .f32x4_lt,
            .@"f<=" => if (wide) .f64x2_le else .f32x4_le,
            .@"f>" => if (wide) .f64x2_gt else .f32x4_gt,
            .@"f>=" => if (wide) .f64x2_ge else .f32x4_ge,
            .@"f=" => if (wide) .f64x2_eq else .f32x4_eq,
            .@"f<>" => if (wide) .f64x2_ne else .f32x4_ne,
            else => unreachable,
        });
    } else w.op(switch (op) {
        .@"f<" => if (wide) .f64_lt else .f32_lt,
        .@"f<=" => if (wide) .f64_le else .f32_le,
        .@"f>" => if (wide) .f64_gt else .f32_gt,
        .@"f>=" => if (wide) .f64_ge else .f32_ge,
        .@"f=" => if (wide) .f64_eq else .f32_eq,
        .@"f<>" => if (wide) .f64_ne else .f32_ne,
        else => unreachable,
    });
}

pub fn truth(w: *Writer, vector: bool) void {
    if (vector) {
        w.put(&.{ @backingInt(wasm.Opcode.i64_const), 0 });
        simd(w, .i64x2_splat);
        simd(w, .i64x2_ne);
    } else {
        w.op(.i64_eqz);
        w.op(.i32_eqz);
    }
}
