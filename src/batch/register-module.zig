const std = @import("std");
const Kernel = @import("lower-kernels.zig").Kernel;
const Writer = @import("wasm-writer.zig").Writer;
const wasm = std.wasm;

const Debug = enum(u8) {
    enter,
    integer,
    float,

    fn kind(self: Debug) wasm.Valtype {
        return switch (self) {
            .enter => .i32,
            .integer => .i64,
            .float => .f64,
        };
    }
};

pub fn header(w: *Writer, pages: usize, kernels: []const Kernel, narrow: bool, debug: bool, group: usize) void {
    const callbacks: []const Debug = if (debug) std.enums.values(Debug) else &.{};
    const math_type = @intFromBool(kernels.len != 0);
    const first_debug_type = 1 + @as(usize, math_type);
    w.put("\x00asm\x01\x00\x00\x00");
    const types = w.section(.type);
    w.uint(first_debug_type + callbacks.len);
    w.put(&.{ 0x60, 0, 0 });
    if (kernels.len != 0) {
        const valtype = @backingInt(if (narrow) wasm.Valtype.f32 else wasm.Valtype.f64);
        w.put(&.{ 0x60, 1, valtype, 1, valtype });
    }
    for (callbacks) |callback| w.put(&.{ 0x60, 1, @backingInt(callback.kind()), 0 });
    w.finish(types);
    const imports = w.section(.import);
    w.uint(1 + kernels.len + callbacks.len);
    w.name("frame");
    w.name("memory");
    w.put(&.{ @backingInt(wasm.ExternalKind.memory), 1 });
    w.uint(pages);
    w.uint(pages);
    for (kernels) |kernel| {
        w.name("math");
        w.name(switch (kernel) {
            inline else => |k| k.importName(narrow),
        });
        w.put(&.{ @backingInt(wasm.ExternalKind.function), 1 });
    }
    for (callbacks, first_debug_type..) |callback, index| {
        w.name("debug");
        w.name(@tagName(callback));
        w.byte(@backingInt(wasm.ExternalKind.function));
        w.uint(index);
    }
    w.finish(imports);
    const functions = w.section(.function);
    w.put(&.{ 1, 0 });
    w.finish(functions);
    const globals = w.section(.global);
    w.put(&.{ 1, @backingInt(wasm.Valtype.i32), 0 });
    w.i32Constant(@intCast(group));
    w.op(.end);
    w.finish(globals);
    const exports = w.section(.@"export");
    w.byte(2);
    w.name("run");
    w.byte(@backingInt(wasm.ExternalKind.function));
    w.uint(kernels.len + callbacks.len);
    w.name("lanes");
    w.put(&.{ @backingInt(wasm.ExternalKind.global), 0 });
    w.finish(exports);
}

pub fn dump(w: *Writer, row: usize, first_callback: usize, width: u8, ints: []const u16, floats: []const u16) void {
    w.reference(.local_get, row);
    w.i32Constant(if (width == 4) 2 else 3);
    w.op(.i32_shr_u);
    w.reference(.call, first_callback + @backingInt(Debug.enter));
    for (ints) |cell| {
        w.reference(.local_get, cell);
        w.reference(.call, first_callback + @backingInt(Debug.integer));
    }
    for (floats) |cell| {
        w.reference(.local_get, cell);
        if (width == 4) w.op(.f64_promote_f32);
        w.reference(.call, first_callback + @backingInt(Debug.float));
    }
    w.op(.@"return");
}
