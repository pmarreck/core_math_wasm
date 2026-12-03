const std = @import("std");
const p = @import("program.zig");
const Writer = @import("wasm-writer.zig").Writer;
const wasm = std.wasm;

const max_instructions = 128;
const output_base = 32768;
const Error = error{ NotLowerable, ResultShape, Underflow };

const Layout = struct {
    width: u8,
    align_log2: u8,
    stride: usize,
    locals: usize,
    argc: usize,
    nresults: usize,
    uniform: u64,

    fn isUniform(self: Layout, index: usize) bool {
        return self.uniform & (@as(u64, 1) << @as(u6, @intCast(index))) != 0;
    }
};

const row = 1;
const end = 2;
const first_value = 3;

fn simd(w: *Writer, op: wasm.SimdOpcode) void {
    w.reference(.simd_prefix, @backingInt(op));
}

fn memarg(w: *Writer, alignment: u8, offset: usize) void {
    w.byte(alignment);
    w.uint(offset);
}

fn laneType(layout: Layout, vector: bool) wasm.Valtype {
    return if (vector) .v128 else if (layout.width == 8) .f64 else .f32;
}

const Expression = struct {
    w: *Writer,
    layout: Layout,
    vector: bool,
    base: usize,
    cells: [max_instructions]u16 = undefined,
    depth: usize = 0,
    used: usize,
    emitted: usize = 0,

    fn pop(self: *Expression) Error!u16 {
        if (self.depth == 0) return error.Underflow;
        self.depth -= 1;
        return self.cells[self.depth];
    }

    fn push(self: *Expression, value: u16) void {
        self.cells[self.depth] = value;
        self.depth += 1;
    }

    fn save(self: *Expression) void {
        self.w.reference(.local_set, self.used);
        self.push(@intCast(self.used));
        self.used += 1;
    }

    fn read(self: *Expression, index: usize) void {
        const shared = self.layout.isUniform(index);
        if (shared) self.w.i32Constant(0) else self.w.reference(.local_get, row);
        if (self.vector) {
            simd(self.w, if (!shared) .v128_load else if (self.layout.width == 8)
                .v128_load64_splat
            else
                .v128_load32_splat);
        } else {
            self.w.op(if (self.layout.width == 8) .f64_load else .f32_load);
        }
        memarg(self.w, self.layout.align_log2, index * self.layout.stride);
        self.w.reference(.local_set, self.base + index);
    }

    fn emit(self: *Expression) Error!void {
        if (self.emitted >= self.layout.nresults) return error.ResultShape;
        const value = try self.pop();
        self.w.reference(.local_get, row);
        self.w.reference(.local_get, value);
        if (self.vector) {
            simd(self.w, .v128_store);
        } else self.w.op(if (self.layout.width == 8) .f64_store else .f32_store);
        memarg(self.w, self.layout.align_log2, output_base + self.emitted * self.layout.stride);
        self.emitted += 1;
    }

    fn constant(self: *Expression, value: f64) void {
        const wide = self.layout.width == 8;
        if (wide) {
            self.w.f64Constant(value);
        } else {
            var encoded: [4]u8 = undefined;
            const bits: u32 = if (std.math.isNan(value)) 0x7fc00000 else @bitCast(@as(f32, @floatCast(value)));
            std.mem.writeInt(u32, &encoded, bits, .little);
            self.w.op(.f32_const);
            self.w.put(&encoded);
        }
        if (self.vector) simd(self.w, if (wide) .f64x2_splat else .f32x4_splat);
        self.save();
    }

    fn arithmetic(self: *Expression, op: p.Word) Error!void {
        const right = try self.pop();
        if (op != .sqrt) self.w.reference(.local_get, try self.pop());
        self.w.reference(.local_get, right);
        const wide = self.layout.width == 8;
        if (self.vector) {
            simd(self.w, switch (op) {
                .fadd => if (wide) .f64x2_add else .f32x4_add,
                .fsub => if (wide) .f64x2_sub else .f32x4_sub,
                .fmul => if (wide) .f64x2_mul else .f32x4_mul,
                .fdiv => if (wide) .f64x2_div else .f32x4_div,
                .sqrt => if (wide) .f64x2_sqrt else .f32x4_sqrt,
                else => unreachable,
            });
        } else self.w.op(switch (op) {
            .fadd => if (wide) .f64_add else .f32_add,
            .fsub => if (wide) .f64_sub else .f32_sub,
            .fmul => if (wide) .f64_mul else .f32_mul,
            .fdiv => if (wide) .f64_div else .f32_div,
            .sqrt => if (wide) .f64_sqrt else .f32_sqrt,
            else => unreachable,
        });
        self.save();
    }

    fn instruction(self: *Expression, ins: p.Instruction) Error!void {
        switch (ins) {
            .param => |index| self.push(@intCast(self.base + index)),
            .float => |number| self.constant(number),
            .word => |word| switch (word) {
                .@"f." => try self.emit(),
                .fadd, .fsub, .fmul, .fdiv, .sqrt => try self.arithmetic(word),
                .fdrop => _ = try self.pop(),
                .fdup => {
                    const top = try self.pop();
                    self.push(top);
                    self.push(top);
                },
                .fswap => {
                    const top = try self.pop();
                    const below = try self.pop();
                    self.push(top);
                    self.push(below);
                },
                else => return error.NotLowerable,
            },
            else => return error.NotLowerable,
        }
    }
};

fn loop(w: *Writer, layout: Layout, instructions: []const p.Instruction, vector: bool, base: usize) Error!void {
    var expr: Expression = .{
        .w = w,
        .layout = layout,
        .vector = vector,
        .base = base,
        .used = base + layout.argc,
    };
    const step: u8 = if (vector) 16 else layout.width;
    for (0..layout.argc) |i| if (layout.isUniform(i)) expr.read(i);
    w.emptyBlock(.block);
    w.emptyBlock(.loop);
    w.reference(.local_get, end);
    w.reference(.local_get, row);
    w.op(.i32_sub);
    w.i32Constant(step);
    w.op(.i32_lt_u);
    w.reference(.br_if, 1);
    for (0..layout.argc) |i| if (!layout.isUniform(i)) expr.read(i);
    for (instructions) |ins| try expr.instruction(ins);
    if (expr.depth != 0 or expr.emitted != layout.nresults) return error.ResultShape;
    w.reference(.local_get, row);
    w.i32Constant(step);
    w.op(.i32_add);
    w.reference(.local_set, row);
    w.reference(.br, 0);
    w.op(.end);
    w.op(.end);
}

fn immutableI32(w: *Writer, value: usize) void {
    w.put(&.{ @backingInt(wasm.Valtype.i32), 0 });
    w.i32Constant(@intCast(value));
    w.op(.end);
}

pub fn encode(program: *const p.Program, outputs: []const u8, uniform: u64, use_simd: bool, buffer: []u8) Error!usize {
    const precision = program.types.precision;
    if (@import("options").c_rounding or program.count > max_instructions or
        (precision != .f64 and precision != .f32)) return error.NotLowerable;
    const kind = program.types.floatKind();
    const params = program.kinds[0..program.arity];
    for (params) |param| if (param != kind) return error.NotLowerable;
    if (outputs.len == 0) return error.ResultShape;
    for (outputs) |tag| if (tag != @backingInt(kind)) return error.ResultShape;
    if (params.len < 64 and uniform >> @as(u6, @intCast(params.len)) != 0) return error.NotLowerable;
    const width: u8 = if (precision == .f64) 8 else 4;
    const lanes: u8 = if (use_simd) 16 / width else 1;
    const raw_capacity = output_base / @as(usize, width) / @max(params.len, outputs.len);
    // 16-byte column alignment for both variants gives them identical layouts.
    const capacity = raw_capacity / (16 / @as(usize, width)) * (16 / @as(usize, width));
    const instructions = program.instructions[0..program.count];
    var locals: usize = params.len;
    for (instructions) |ins| {
        switch (ins) {
            .float => locals += 1,
            .word => |word| switch (word) {
                .fadd, .fsub, .fmul, .fdiv, .sqrt => locals += 1,
                else => {},
            },
            else => {},
        }
    }
    const layout: Layout = .{
        .width = width,
        .align_log2 = if (width == 8) 3 else 2,
        .stride = capacity * width,
        .locals = locals,
        .argc = params.len,
        .nresults = outputs.len,
        .uniform = uniform,
    };
    var w: Writer = .{ .buffer = buffer };
    w.put("\x00asm\x01\x00\x00\x00");
    const i32_type = @backingInt(wasm.Valtype.i32);
    const types = w.section(.type);
    w.put(&.{ 1, 0x60, 1, i32_type, 1, i32_type });
    w.finish(types);
    const functions = w.section(.function);
    w.put(&.{ 1, 0 });
    w.finish(functions);
    const memory = w.section(.memory);
    w.put(&.{ 1, 1, 1, 1 });
    w.finish(memory);
    const globals = w.section(.global);
    w.byte(3);
    immutableI32(&w, capacity);
    immutableI32(&w, output_base);
    immutableI32(&w, lanes);
    w.finish(globals);
    const exports = w.section(.@"export");
    w.byte(5);
    w.name("run");
    w.put(&.{ @backingInt(wasm.ExternalKind.function), 0 });
    w.name("memory");
    w.put(&.{ @backingInt(wasm.ExternalKind.memory), 0 });
    for ([_][]const u8{ "capacity", "output", "lanes" }, 0..) |name, index| {
        w.name(name);
        w.put(&.{ @backingInt(wasm.ExternalKind.global), @intCast(index) });
    }
    w.finish(exports);
    const code = w.section(.code);
    w.byte(1);
    const body = w.sized();
    w.byte(if (use_simd) 3 else 2);
    w.put(&.{ 2, i32_type });
    w.uint(layout.locals);
    w.byte(@backingInt(laneType(layout, false)));
    if (use_simd) {
        w.uint(layout.locals);
        w.byte(@backingInt(wasm.Valtype.v128));
    }
    w.reference(.local_get, 0);
    w.i32Constant(@intCast(capacity));
    w.op(.i32_gt_u);
    w.emptyBlock(.@"if");
    w.i32Constant(@backingInt(p.Status.input_limit));
    w.op(.@"return");
    w.op(.end);

    w.reference(.local_get, 0);
    w.i32Constant(width);
    w.op(.i32_mul);
    w.reference(.local_set, end);
    if (use_simd) try loop(&w, layout, instructions, true, first_value + layout.locals);
    try loop(&w, layout, instructions, false, first_value);
    w.i32Constant(0);
    w.op(.end);
    w.finish(body);
    w.finish(code);
    return w.len;
}
