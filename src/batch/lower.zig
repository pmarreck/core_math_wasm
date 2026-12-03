const std = @import("std");
const p = @import("program.zig");
const wasm = std.wasm;

const max_instructions = 128;
const max_results = p.max_params;
const Kernel = @import("lower-kernels.zig").Kernel;
const Error = error{ NotLowerable, ResultShape, Underflow };

const Writer = @import("wasm-writer.zig").Writer;
const valueType = @import("wasm-writer.zig").valueType;
const row_ops = @import("row-ops.zig");

const Stack = struct {
    cells: [max_instructions]u16 = undefined,
    len: usize = 0,

    fn push(self: *Stack, local: u16) void {
        self.cells[self.len] = local;
        self.len += 1;
    }

    fn pop(self: *Stack) Error!u16 {
        if (self.len == 0) return error.Underflow;
        self.len -= 1;
        return self.cells[self.len];
    }
};

const Lowering = struct {
    code: Writer,
    params: []const p.Kind,
    outputs: []const u8,
    pair_address: ?usize,
    int_kind: p.Kind,
    float_kind: p.Kind,
    locals: [2 * max_instructions]p.Kind = undefined,
    local_count: usize = 0,
    returns: [max_results]u16 = undefined,
    return_count: usize = 0,
    imports: [std.meta.tags(Kernel).len]Kernel = undefined,
    import_count: usize = 0,
    sincos_buffer: ?usize = null,
    guarded: bool = false,
    ints: Stack = .{},
    floats: Stack = .{},

    fn store(self: *Lowering, kind: p.Kind) void {
        const index: u16 = @intCast(self.params.len + self.local_count);
        self.locals[self.local_count] = kind;
        self.local_count += 1;
        self.code.reference(.local_set, index);
        self.stack(kind).push(index);
    }

    fn stack(self: *Lowering, kind: p.Kind) *Stack {
        return if (kind == self.int_kind) &self.ints else &self.floats;
    }

    fn emit(self: *Lowering, kind: p.Kind) Error!void {
        const local = try self.stack(kind).pop();
        if (self.return_count == self.outputs.len or self.outputs[self.return_count] != @backingInt(kind))
            return error.ResultShape;
        self.returns[self.return_count] = local;
        self.return_count += 1;
    }

    fn floatOpcode(self: *Lowering, narrow: wasm.Opcode, wide: wasm.Opcode) wasm.Opcode {
        return if (self.float_kind == .f32) narrow else wide;
    }

    fn importKernel(self: *Lowering, kind: Kernel) usize {
        if (std.mem.indexOfScalar(Kernel, self.imports[0..self.import_count], kind)) |index| return index;
        const index = self.import_count;
        self.imports[index] = kind;
        self.import_count += 1;
        return index;
    }

    fn pairedTrig(self: *Lowering) Error!void {
        const angle = try self.floats.pop();
        const width: u8 = if (self.float_kind == .f32) 4 else 8;
        const load = self.floatOpcode(.f32_load, .f64_load);
        const alignment: u8 = if (self.float_kind == .f32) 2 else 3;
        self.sincos_buffer = self.sincos_buffer orelse self.importKernel(.sincos_buffer);
        self.code.reference(.local_get, angle);
        self.code.reference(.global_get, 0);
        self.code.reference(.global_get, 0);
        self.code.op(.i32_const);
        self.code.byte(width);
        self.code.op(.i32_add);
        self.code.reference(.call, self.importKernel(.sincos));
        // Copy both results into locals before another call can overwrite
        // the buffer. Worth leaves cosine below sine on its float stack.
        for ([_]u8{ width, 0 }) |offset| {
            self.code.reference(.global_get, 0);
            self.code.op(load);
            self.code.put(&.{ alignment, offset });
            self.store(self.float_kind);
        }
    }

    fn guardBinary(self: *Lowering, kernel: Kernel, left: u16, right: u16, result: u16) void {
        self.guarded = true;
        const w = &self.code;
        w.reference(.local_get, result);
        w.reference(.local_get, result);
        w.op(.f64_ne);
        w.emptyBlock(.@"if");
        for ([_]u16{ left, right }) |input| {
            w.reference(.local_get, input);
            w.op(.f64_abs);
            w.f64Constant(std.math.inf(f64));
            w.op(.f64_lt);
        }
        w.op(.i32_and);
        if (kernel == .pow) {
            // A negative base with a non-integral exponent is a domain NaN.
            w.reference(.local_get, left);
            w.f64Constant(0);
            w.op(.f64_ge);
            w.reference(.local_get, right);
            w.op(.f64_trunc);
            w.reference(.local_get, right);
            w.op(.f64_eq);
            w.op(.i32_or);
            w.op(.i32_and);
        }
        w.emptyBlock(.@"if");
        w.i32Constant(@intCast(@backingInt(p.Status.unresolved_rounding)));
        w.reference(.global_set, 1);
        w.reference(.br, 2);
        w.op(.end);
        w.op(.end);
    }

    fn binaryKernel(self: *Lowering, op: p.Word) Error!void {
        const kernel: Kernel = switch (op) {
            .atan2, .atan2_nan => .atan2,
            .atan2pi, .atan2pi_nan => .atan2pi,
            .hypot => .hypot,
            .pow => .pow,
            .fmod => .fmod,
            else => unreachable,
        };
        const right = try self.floats.pop();
        const left = try self.floats.pop();
        self.code.reference(.local_get, left);
        self.code.reference(.local_get, right);
        self.code.reference(.call, self.importKernel(kernel));
        self.store(self.float_kind);
        if (self.float_kind == .float and (op == .atan2 or op == .atan2pi or op == .pow))
            self.guardBinary(kernel, left, right, self.floats.cells[self.floats.len - 1]);
    }

    fn predicate(self: *Lowering, op: p.Word) Error!void {
        const right = try self.floats.pop();
        const w = &self.code;
        w.op(.i32_const);
        w.byte(0);
        switch (op) {
            .fisnan => {
                w.reference(.local_get, right);
                w.reference(.local_get, right);
                w.op(self.floatOpcode(.f32_ne, .f64_ne));
            },
            .fisfinite => {
                w.reference(.local_get, right);
                w.op(self.floatOpcode(.f32_abs, .f64_abs));
                if (self.float_kind == .f32) {
                    w.op(.f32_const);
                    w.put(&.{ 0, 0, 0x80, 0x7f }); // +infinity, little endian
                } else w.f64Constant(std.math.inf(f64));
                w.op(self.floatOpcode(.f32_lt, .f64_lt));
            },
            else => {
                w.reference(.local_get, try self.floats.pop());
                w.reference(.local_get, right);
                w.op(switch (op) {
                    .@"f<" => self.floatOpcode(.f32_lt, .f64_lt),
                    .@"f<=" => self.floatOpcode(.f32_le, .f64_le),
                    .@"f>" => self.floatOpcode(.f32_gt, .f64_gt),
                    .@"f>=" => self.floatOpcode(.f32_ge, .f64_ge),
                    .@"f=" => self.floatOpcode(.f32_eq, .f64_eq),
                    .@"f<>" => self.floatOpcode(.f32_ne, .f64_ne),
                    else => unreachable,
                });
            },
        }
        // Wasm comparisons yield 0 or 1. Worth true has all bits set.
        w.op(.i32_sub);
        if (self.int_kind == .int) w.op(.i64_extend_i32_s);
        self.store(self.int_kind);
    }

    fn toInt(self: *Lowering, op: p.Word) Error!void {
        const wide = self.float_kind == .float;
        const unsigned = self.int_kind == .u32;
        const w = &self.code;
        w.reference(.local_get, try self.floats.pop());
        w.op(switch (op) {
            .to_int => self.floatOpcode(.f32_trunc, .f64_trunc),
            .to_int_floor => self.floatOpcode(.f32_floor, .f64_floor),
            .to_int_ceil => self.floatOpcode(.f32_ceil, .f64_ceil),
            .to_int_nearest_even => self.floatOpcode(.f32_nearest, .f64_nearest),
            else => unreachable,
        });
        self.store(self.float_kind);
        const rounded = try self.floats.pop();
        w.reference(.local_get, rounded);
        row_ops.constant(w, if (unsigned) 0 else -0x1p63, wide, false);
        w.op(self.floatOpcode(.f32_ge, .f64_ge));
        w.reference(.local_get, rounded);
        row_ops.constant(w, if (unsigned) 0x1p32 else 0x1p63, wide, false);
        w.op(self.floatOpcode(.f32_lt, .f64_lt));
        w.op(.i32_and);
        w.op(.i32_eqz);
        w.emptyBlock(.@"if");
        w.i32Constant(@backingInt(p.Status.conversion));
        w.reference(.global_set, 1);
        w.reference(.br, 1);
        w.op(.end);
        self.guarded = true;
        w.reference(.local_get, rounded);
        w.op(if (unsigned) self.floatOpcode(.i32_trunc_f32_u, .i32_trunc_f64_u) else self.floatOpcode(.i64_trunc_f32_s, .i64_trunc_f64_s));
        self.store(self.int_kind);
    }

    fn word(self: *Lowering, op: p.Word) Error!void {
        switch (op) {
            .@".", .@"f." => return self.emit(if (op == .@".") self.int_kind else self.float_kind),
            .dup, .fdup, .swap, .fswap, .drop, .fdrop => {
                const values = self.stack(switch (op) {
                    .dup, .swap, .drop => self.int_kind,
                    else => self.float_kind,
                });
                const top = try values.pop();
                switch (op) {
                    .swap, .fswap => {
                        const other = try values.pop();
                        values.push(top);
                        values.push(other);
                    },
                    .dup, .fdup => {
                        values.push(top);
                        values.push(top);
                    },
                    else => {},
                }
            },
            .select, .fselect => {
                const flag = try self.ints.pop();
                const kind = if (op == .select) self.int_kind else self.float_kind;
                const values = self.stack(kind);
                const no = try values.pop();
                self.code.reference(.local_get, try values.pop());
                self.code.reference(.local_get, no);
                self.code.reference(.local_get, flag);
                if (self.int_kind == .int) {
                    self.code.op(.i64_eqz);
                    self.code.op(.i32_eqz);
                }
                self.code.op(.select);
                self.store(kind);
            },
            .@"f<", .@"f<=", .@"f>", .@"f>=", .@"f=", .@"f<>", .fisnan, .fisfinite => try self.predicate(op),
            .wrap_add, .wrap_sub, .wrap_mul => {
                const right = try self.ints.pop();
                self.code.reference(.local_get, try self.ints.pop());
                self.code.reference(.local_get, right);
                row_ops.wrappingArithmetic(&self.code, op, self.int_kind == .u32, false);
                self.store(self.int_kind);
            },
            .to_float => {
                self.code.reference(.local_get, try self.ints.pop());
                self.code.op(if (self.int_kind == .u32)
                    self.floatOpcode(.f32_convert_i32_u, .f64_convert_i32_u)
                else
                    self.floatOpcode(.f32_convert_i64_s, .f64_convert_i64_s));
                self.store(self.float_kind);
            },
            .to_int, .to_int_floor, .to_int_ceil, .to_int_nearest_even => try self.toInt(op),
            .fadd, .fsub, .fmul, .fdiv, .fmin, .fmax => {
                const right = try self.floats.pop();
                self.code.reference(.local_get, try self.floats.pop());
                self.code.reference(.local_get, right);
                self.code.op(switch (op) {
                    .fadd => self.floatOpcode(.f32_add, .f64_add),
                    .fsub => self.floatOpcode(.f32_sub, .f64_sub),
                    .fmul => self.floatOpcode(.f32_mul, .f64_mul),
                    .fdiv => self.floatOpcode(.f32_div, .f64_div),
                    .fmin => self.floatOpcode(.f32_min, .f64_min),
                    .fmax => self.floatOpcode(.f32_max, .f64_max),
                    else => unreachable,
                });
                self.store(self.float_kind);
            },
            .sqrt, .fneg, .fabs, .floor, .ceil, .ftrunc, .fnearest => {
                self.code.reference(.local_get, try self.floats.pop());
                self.code.op(switch (op) {
                    .sqrt => self.floatOpcode(.f32_sqrt, .f64_sqrt),
                    .fneg => self.floatOpcode(.f32_neg, .f64_neg),
                    .fabs => self.floatOpcode(.f32_abs, .f64_abs),
                    .floor => self.floatOpcode(.f32_floor, .f64_floor),
                    .ceil => self.floatOpcode(.f32_ceil, .f64_ceil),
                    .ftrunc => self.floatOpcode(.f32_trunc, .f64_trunc),
                    .fnearest => self.floatOpcode(.f32_nearest, .f64_nearest),
                    else => unreachable,
                });
                self.store(self.float_kind);
            },
            inline .sin, .cos, .tan, .asin, .acos, .atan, .exp, .expm1, .log, .log2, .log10, .cbrt, .tanh, .fround => |kernel_word| {
                self.code.reference(.local_get, try self.floats.pop());
                self.code.reference(.call, self.importKernel(@field(Kernel, @tagName(kernel_word))));
                self.store(self.float_kind);
            },
            .sincos => try self.pairedTrig(),
            .atan2, .atan2_nan, .atan2pi, .atan2pi_nan, .hypot, .pow, .fmod => try self.binaryKernel(op),
            else => return error.NotLowerable,
        }
    }

    fn instruction(self: *Lowering, value: p.Instruction) Error!void {
        switch (value) {
            .param => |index| self.stack(self.params[index]).push(index),
            .word => |op| try self.word(op),
            .int => |number| {
                if (self.int_kind == .u32) {
                    self.code.i32Constant(@bitCast(@as(u32, @intCast(number))));
                } else {
                    var encoded: [10]u8 = undefined;
                    std.leb.writeSignedFixed(10, &encoded, number);
                    self.code.op(.i64_const);
                    self.code.put(&encoded);
                }
                self.store(self.int_kind);
            },
            .float => |number| {
                if (self.float_kind == .f32) {
                    var encoded: [4]u8 = undefined;
                    std.mem.writeInt(u32, &encoded, if (std.math.isNan(number))
                        0x7fc00000
                    else
                        @bitCast(@as(f32, @floatCast(number))), .little);
                    self.code.op(.f32_const);
                    self.code.put(&encoded);
                } else {
                    self.code.f64Constant(number);
                }
                self.store(self.float_kind);
            },
            else => return error.NotLowerable,
        }
    }

    fn emitResults(self: *const Lowering, w: *Writer) void {
        const returns = self.returns[0..self.return_count];
        if (self.pair_address) |address| {
            const narrow = self.float_kind == .f32;
            const alignment: u8 = if (narrow) 2 else 3;
            const width: u8 = if (narrow) 4 else 8;
            for (returns, [_]u8{ 0, width }) |index, offset| {
                w.i32Constant(@intCast(address));
                w.reference(.local_get, index);
                w.op(if (narrow) .f32_store else .f64_store);
                w.put(&.{ alignment, offset });
            }
        } else for (returns) |index| w.reference(.local_get, index);
    }

    fn module(self: *const Lowering, output: []u8) usize {
        var w: Writer = .{ .buffer = output };
        w.put("\x00asm\x01\x00\x00\x00");
        const types = w.section(.type);
        const has_imports = self.import_count > 0;
        const paired = self.sincos_buffer != null;
        const binary = for (self.imports[0..self.import_count]) |kernel| {
            if (kernel.signature() == 4) break true;
        } else false;
        const memory = paired or self.pair_address != null;
        const kernel_types: u8 = if (binary) 5 else if (paired) 4 else @intFromBool(has_imports);
        const entry_type = kernel_types;
        w.uint(1 + @as(usize, entry_type));
        if (has_imports) {
            w.put(&.{ 0x60, 1 });
            w.kind(self.float_kind);
            w.byte(1);
            w.kind(self.float_kind);
        }
        if (paired or binary) {
            w.put(&.{ 0x60, 0, 1, @backingInt(wasm.Valtype.i32) });
            w.put(&.{ 0x60, 3 });
            w.kind(self.float_kind);
            w.put(&.{ @backingInt(wasm.Valtype.i32), @backingInt(wasm.Valtype.i32), 0 });
            w.put(&.{ 0x60, 0, 0 });
        }
        if (binary) {
            w.put(&.{ 0x60, 2 });
            w.kind(self.float_kind);
            w.kind(self.float_kind);
            w.byte(1);
            w.kind(self.float_kind);
        }
        w.byte(0x60);
        w.uint(self.params.len);
        for (self.params) |kind| w.kind(kind);
        w.uint(if (self.pair_address == null) self.outputs.len else 0);
        if (self.pair_address == null) for (self.outputs) |kind| w.kind(@fromBackingInt(@intCast(kind)));
        w.finish(types);
        if (has_imports or memory) {
            const imports = w.section(.import);
            w.uint(self.import_count + @intFromBool(memory));
            for (self.imports[0..self.import_count]) |kind| {
                w.name("math");
                w.name(switch (kind) {
                    inline else => |k| k.importName(self.float_kind == .f32),
                });
                w.put(&.{ @backingInt(wasm.ExternalKind.function), kind.signature() });
            }
            if (memory) {
                w.name("math");
                w.name("memory");
                w.put(&.{ @backingInt(wasm.ExternalKind.memory), 0, 1 });
            }
            w.finish(imports);
        }
        const functions = w.section(.function);
        w.put(&.{ if (paired) 2 else 1, entry_type });
        if (paired) w.byte(3);
        w.finish(functions);
        if (paired or self.guarded) {
            const globals = w.section(.global);
            const global_count: u8 = if (self.guarded) 2 else 1;
            w.byte(global_count);
            for (0..global_count) |_| {
                w.put(&.{ @backingInt(wasm.Valtype.i32), 1, @backingInt(wasm.Opcode.i32_const), 0 });
                w.op(.end);
            }
            w.finish(globals);
        }
        const exports = w.section(.@"export");
        w.byte(if (self.guarded) 2 else 1);
        w.name("run");
        w.byte(@backingInt(wasm.ExternalKind.function));
        w.uint(self.import_count);
        if (self.guarded) {
            w.name("status");
            w.put(&.{ @backingInt(wasm.ExternalKind.global), 1 });
        }
        w.finish(exports);
        if (paired) {
            const start = w.section(.start);
            w.uint(self.import_count + 1);
            w.finish(start);
        }
        const code = w.section(.code);
        w.byte(if (paired) 2 else 1);
        const body = w.sized();
        w.uint(self.local_count);
        for (self.locals[0..self.local_count]) |kind| {
            w.byte(1);
            w.kind(kind);
        }
        if (self.guarded) {
            w.i32Constant(0);
            w.reference(.global_set, 1);
            w.emptyBlock(.block);
        }
        w.put(self.code.buffer[0..self.code.len]);
        self.emitResults(&w);
        if (self.guarded) {
            w.op(.@"return");
            w.op(.end);
            if (self.pair_address == null) for (self.outputs) |tag| {
                switch (valueType(@fromBackingInt(@intCast(tag)))) {
                    .i32 => w.i32Constant(0),
                    .i64 => w.put(&.{ @backingInt(wasm.Opcode.i64_const), 0 }),
                    .f32 => w.put(&.{ @backingInt(wasm.Opcode.f32_const), 0, 0, 0, 0 }),
                    .f64 => w.f64Constant(0),
                    else => unreachable,
                }
            };
        }
        w.op(.end);
        w.finish(body);
        if (self.sincos_buffer) |getter| {
            const initializer = w.sized();
            w.byte(0);
            w.reference(.call, getter);
            w.reference(.global_set, 0);
            w.op(.end);
            w.finish(initializer);
        }
        w.finish(code);
        return w.len;
    }
};

pub fn encode(program: *const p.Program, outputs: []const u8, pair_address: ?usize, buffer: []u8) Error!usize {
    if (@import("options").c_rounding or program.count > max_instructions or
        (program.types.precision != .f32 and program.types.precision != .f64))
        return error.NotLowerable;
    const float_kind = program.types.floatKind();
    if (pair_address != null and (outputs.len != 2 or outputs[0] != @backingInt(float_kind) or
        outputs[1] != @backingInt(float_kind))) return error.ResultShape;
    // Guarded kernels and conversions use fewer than 96 bytes per word.
    var code: [max_instructions * 96]u8 = undefined;
    var lowering: Lowering = .{
        .code = .{ .buffer = &code },
        .params = program.kinds[0..program.arity],
        .outputs = outputs,
        .pair_address = pair_address,
        .int_kind = program.types.intKind(),
        .float_kind = float_kind,
    };
    for (program.instructions[0..program.count]) |instruction| try lowering.instruction(instruction);
    if (lowering.return_count != outputs.len or lowering.ints.len != 0 or lowering.floats.len != 0) return error.ResultShape;
    return lowering.module(buffer);
}
