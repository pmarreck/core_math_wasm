const p = @import("program.zig");
const ops = @import("row-ops.zig");
const Writer = @import("wasm-writer.zig").Writer;

pub fn guard(w: *Writer, status: p.Status, depth: usize) void {
    w.emptyBlock(.@"if");
    w.i32Constant(@intCast(@backingInt(status)));
    w.reference(.global_set, 1);
    w.reference(.br, depth);
    w.op(.end);
}

pub fn toInt(w: *Writer, op: p.Word, wide: bool, kind: p.Kind, input: u16, rounded: u16) void {
    w.reference(.local_get, input);
    ops.floatArithmetic(w, switch (op) {
        .to_int => .ftrunc,
        .to_int_floor => .floor,
        .to_int_ceil => .ceil,
        .to_int_nearest_even => .fnearest,
        else => unreachable,
    }, wide, false);
    w.reference(.local_tee, rounded);
    ops.constant(w, switch (kind) { .u32 => 0, .i32 => -0x1p31, else => -0x1p63 }, wide, false);
    ops.compare(w, .@"f>=", wide, false);
    w.reference(.local_get, rounded);
    ops.constant(w, switch (kind) { .u32 => 0x1p32, .i32 => 0x1p31, else => 0x1p63 }, wide, false);
    ops.compare(w, .@"f<", wide, false);
    w.op(.i32_and);
    w.op(.i32_eqz);
    guard(w, .conversion, 1);
    w.reference(.local_get, rounded);
    w.op(switch (kind) {
        .u32 => if (wide) .i32_trunc_f64_u else .i32_trunc_f32_u,
        .i32 => if (wide) .i32_trunc_f64_s else .i32_trunc_f32_s,
        else => if (wide) .i64_trunc_f64_s else .i64_trunc_f32_s,
    });
}

pub fn toFloat(w: *Writer, wide: bool, kind: p.Kind, input: u16) void {
    w.reference(.local_get, input);
    w.op(switch (kind) {
        .u32 => if (wide) .f64_convert_i32_u else .f32_convert_i32_u,
        .i32 => if (wide) .f64_convert_i32_s else .f32_convert_i32_s,
        else => if (wide) .f64_convert_i64_s else .f32_convert_i64_s,
    });
}

pub fn checkedI32(w: *Writer, op: p.Word, left: u16, right: u16, result: u16) void {
    if (op == .div) {
        w.reference(.local_get, right);
        w.op(.i32_eqz);
        guard(w, .divide_zero, 1);
    }
    w.reference(.local_get, left);
    w.op(.i64_extend_i32_s);
    w.reference(.local_get, right);
    w.op(.i64_extend_i32_s);
    w.op(switch (op) {
        .add => .i64_add,
        .sub => .i64_sub,
        .mul => .i64_mul,
        .div => .i64_div_s,
        else => unreachable,
    });
    w.reference(.local_tee, result);
    w.op(.i32_wrap_i64);
    w.op(.i64_extend_i32_s);
    w.reference(.local_get, result);
    w.op(.i64_ne);
    guard(w, .overflow, 1);
    w.reference(.local_get, result);
    w.op(.i32_wrap_i64);
}
