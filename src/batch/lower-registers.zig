const std = @import("std");
const p = @import("program.zig");
const regs = @import("registers.zig");
const ops = @import("row-ops.zig");
const Writer = @import("wasm-writer.zig").Writer;
const wasm = std.wasm;

const max_instructions = 128;
const row = 0;
const first_value = 1;
const Error = error{ NotLowerable, ResultShape, Underflow, ArgumentType };

const Stack = struct {
    const Cell = u16;
    cells: [max_instructions]Cell = undefined,
    len: usize = 0,
    next: usize,

    fn pop(self: *Stack) Error!Cell {
        if (self.len == 0) return error.Underflow;
        self.len -= 1;
        return self.cells[self.len];
    }

    fn push(self: *Stack, value: Cell) void {
        self.cells[self.len] = value;
        self.len += 1;
    }

    fn save(self: *Stack, w: *Writer) Cell {
        const index = self.next;
        self.next += 1;
        w.reference(.local_set, index);
        return @intCast(index);
    }
};

const Layout = struct {
    float: regs.Bank,
    stride: usize,
    width: u8,
    uniform: regs.Mask,
    used_uniform: regs.Mask = 0,
    has_float: bool = false,
    has_int: bool = false,
};

const Expression = struct {
    w: *Writer,
    layout: Layout,
    vector: bool,
    floats: Stack,
    ints: Stack,
    cached: [regs.slot_count]?Stack.Cell = @splat(null),

    fn load(self: *Expression, access: regs.Access, uniform: bool) Stack.Cell {
        const bank = access.bank();
        const w = self.w;
        self.address(bank, uniform);
        if (self.vector) {
            ops.simd(w, if (!uniform) .v128_load else if (bank == .f32) .v128_load32_splat else .v128_load64_splat);
        } else w.op(switch (bank) {
            .f32 => .f32_load,
            .f64 => .f64_load,
            .i64 => .i64_load,
        });
        ops.memarg(w, if (bank == .f32) 2 else 3, access.offset(self.layout.stride));
        return self.stack(bank).save(w);
    }

    fn address(self: *Expression, bank: regs.Bank, uniform: bool) void {
        if (uniform) {
            self.w.i32Constant(0);
        } else {
            self.w.reference(.local_get, row);
            if (bank.width() > self.layout.width) {
                self.w.i32Constant(1);
                self.w.op(.i32_shl);
            }
        }
    }

    fn stack(self: *Expression, bank: regs.Bank) *Stack {
        return if (bank == .i64) &self.ints else &self.floats;
    }

    fn register(self: *Expression, access: regs.Access) Error!void {
        const bank = access.bank();
        const cells = self.stack(bank);
        const cached = &self.cached[access.slot];
        if (!access.write) {
            const value = cached.* orelse self.load(access, false);
            cached.* = value;
            cells.push(value);
            return;
        }
        const value = try cells.pop();
        self.address(bank, false);
        self.w.reference(.local_get, value);
        if (self.vector) {
            ops.simd(self.w, .v128_store);
        } else self.w.op(switch (bank) {
            .f32 => .f32_store,
            .f64 => .f64_store,
            .i64 => .i64_store,
        });
        ops.memarg(self.w, if (bank == .f32) 2 else 3, access.offset(self.layout.stride));
        cached.* = value;
    }

    fn instruction(self: *Expression, ins: p.Instruction) Error!void {
        const w = self.w;
        switch (ins) {
            .register => |access| try self.register(access),
            .float => |value| {
                ops.constant(w, value, self.layout.float == .f64, self.vector);
                self.floats.push(self.floats.save(w));
            },
            .int => |value| {
                var bytes: [10]u8 = undefined;
                std.leb.writeSignedFixed(10, &bytes, value);
                w.op(.i64_const);
                w.put(&bytes);
                if (self.vector) ops.simd(w, .i64x2_splat);
                self.ints.push(self.ints.save(w));
            },
            .word => |word| switch (word) {
                .fadd, .fsub, .fmul, .fdiv, .sqrt => {
                    const right = try self.floats.pop();
                    if (word != .sqrt) w.reference(.local_get, try self.floats.pop());
                    w.reference(.local_get, right);
                    ops.floatArithmetic(w, word, self.layout.float == .f64, self.vector);
                    self.floats.push(self.floats.save(w));
                },
                .band, .bor, .bxor, .bnot => {
                    const right = try self.ints.pop();
                    if (word != .bnot) w.reference(.local_get, try self.ints.pop());
                    w.reference(.local_get, right);
                    if (self.vector) {
                        ops.simd(w, switch (word) {
                            .band => .v128_and,
                            .bor => .v128_or,
                            .bxor => .v128_xor,
                            .bnot => .v128_not,
                            else => unreachable,
                        });
                    } else {
                        if (word == .bnot) w.put(&.{ @backingInt(wasm.Opcode.i64_const), 0x7f });
                        w.op(switch (word) {
                            .band => .i64_and,
                            .bor => .i64_or,
                            .bxor, .bnot => .i64_xor,
                            else => unreachable,
                        });
                    }
                    self.ints.push(self.ints.save(w));
                },
                .fdup, .dup => {
                    const cells = if (word == .fdup) &self.floats else &self.ints;
                    const value = try cells.pop();
                    cells.push(value);
                    cells.push(value);
                },
                .fswap, .swap => {
                    const cells = if (word == .fswap) &self.floats else &self.ints;
                    const right = try cells.pop();
                    const left = try cells.pop();
                    cells.push(right);
                    cells.push(left);
                },
                .fdrop => _ = try self.floats.pop(),
                .drop => _ = try self.ints.pop(),
                else => return error.NotLowerable,
            },
            else => return error.NotLowerable,
        }
    }
};

fn range(
    w: *Writer,
    layout: Layout,
    instructions: []const p.Instruction,
    start: usize,
    count: usize,
    group: usize,
    first: usize,
) Error!void {
    if (count == 0) return;
    var expr: Expression = .{
        .w = w,
        .layout = layout,
        .vector = group != 1,
        .floats = .{ .next = first },
        .ints = .{ .next = first + if (layout.has_float) instructions.len else @as(usize, 0) },
    };
    for (0..regs.slot_count) |slot| {
        const access: regs.Access = .{ .slot = @intCast(slot), .write = false };
        if (layout.used_uniform & access.bit() != 0) expr.cached[slot] = expr.load(access, true);
    }
    if (start != 0) {
        w.i32Constant(@intCast(start * layout.width));
        w.reference(.local_set, row);
    }
    const repeated = count > group;
    if (repeated) w.emptyBlock(.loop);
    for (instructions) |ins| try expr.instruction(ins);
    if (expr.floats.len != 0 or expr.ints.len != 0) return error.ResultShape;
    if (repeated) {
        w.reference(.local_get, row);
        w.i32Constant(@intCast(group * layout.width));
        w.op(.i32_add);
        w.reference(.local_tee, row);
        w.i32Constant(@intCast((start + count) * layout.width));
        w.op(.i32_lt_u);
        w.reference(.br_if, 0);
        w.op(.end);
    }
}

pub fn encode(program: *const p.Program, lanes: usize, uniform: regs.Mask, use_simd: bool, buffer: []u8) Error!usize {
    if (program.arity != 0 or program.count > max_instructions or program.types.c_rounding != .nearest_even)
        return error.NotLowerable;
    const float: regs.Bank = switch (program.types.precision) {
        .f32 => .f32,
        .f64 => .f64,
        else => return error.NotLowerable,
    };
    const instructions = program.instructions[0..program.count];
    var layout: Layout = .{ .float = float, .width = 8, .stride = std.mem.alignForward(usize, lanes, 4), .uniform = uniform };
    for (instructions) |ins| switch (ins) {
        .register => |access| {
            const bank = access.bank();
            if (bank == .i64) {
                if (program.types.intKind() != .int) return error.ArgumentType;
                layout.has_int = true;
            } else {
                if (bank != float) return error.ArgumentType;
                layout.has_float = true;
            }
            if (layout.uniform & access.bit() != 0) {
                if (access.write) return error.ArgumentType;
                layout.used_uniform |= access.bit();
            }
        },
        .float => layout.has_float = true,
        .int => {
            if (program.types.intKind() != .int) return error.ArgumentType;
            layout.has_int = true;
        },
        else => {},
    };
    const narrow = float == .f32 and layout.has_float;
    if (narrow) layout.width = 4;
    const max_group: usize = 16 / layout.width;
    const group: usize = if (use_simd and lanes >= max_group and !(narrow and layout.has_int)) max_group else 1;
    const vector_rows = if (group == 1) 0 else lanes / group * group;
    const scalar_rows = lanes - vector_rows;
    const pages = (160 * layout.stride + 65535) / 65536;
    const buckets = @as(usize, @intFromBool(layout.has_float)) + @intFromBool(layout.has_int);

    var w: Writer = .{ .buffer = buffer };
    w.put("\x00asm\x01\x00\x00\x00");
    const types = w.section(.type);
    w.put(&.{ 1, 0x60, 0, 0 });
    w.finish(types);
    const imports = w.section(.import);
    w.byte(1);
    w.name("frame");
    w.name("memory");
    w.put(&.{ @backingInt(wasm.ExternalKind.memory), 1 });
    w.uint(pages);
    w.uint(pages);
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
    w.put(&.{ @backingInt(wasm.ExternalKind.function), 0 });
    w.name("lanes");
    w.put(&.{ @backingInt(wasm.ExternalKind.global), 0 });
    w.finish(exports);
    const code = w.section(.code);
    w.byte(1);
    const body = w.sized();
    w.uint(1 + (if (scalar_rows > 0) buckets else 0) + @intFromBool(vector_rows > 0 and buckets > 0));
    w.put(&.{ 1, @backingInt(wasm.Valtype.i32) });
    if (scalar_rows > 0) {
        if (layout.has_float) locals(&w, instructions.len, if (narrow) .f32 else .f64);
        if (layout.has_int) locals(&w, instructions.len, .i64);
    }
    if (vector_rows > 0 and buckets > 0) locals(&w, instructions.len * buckets, .v128);
    const vector_first = first_value + if (scalar_rows > 0) instructions.len * buckets else @as(usize, 0);
    try range(&w, layout, instructions, 0, vector_rows, group, vector_first);
    try range(&w, layout, instructions, vector_rows, scalar_rows, 1, first_value);
    w.op(.end);
    w.finish(body);
    w.finish(code);
    return w.len;
}

fn locals(w: *Writer, count: usize, kind: wasm.Valtype) void {
    w.uint(count);
    w.byte(@backingInt(kind));
}
