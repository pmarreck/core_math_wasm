const std = @import("std");
const p = @import("program.zig");
const wasm = std.wasm;

const max_instructions = 128;
const max_results = p.max_params;
const Kernel = enum {
    sin,
    cos,
    exp,
    log,
    cbrt,
    sincos,
    sincos_buffer,

    fn importName(comptime self: Kernel, narrow: bool) []const u8 {
        return switch (self) {
            .sincos_buffer => if (narrow) "cm_sincos32_buffer" else "cm_sincos64_buffer",
            else => if (narrow) "cr_" ++ @tagName(self) ++ "f" else "cr_" ++ @tagName(self),
        };
    }

    fn signature(self: Kernel) u8 {
        return switch (self) {
            .sincos_buffer => 1,
            .sincos => 2,
            else => 0,
        };
    }
};
const Error = error{ NotLowerable, ResultShape, Underflow };

fn valueType(kind: p.Kind) wasm.Valtype {
    return switch (kind) {
        .int => .i64,
        .u32 => .i32,
        .float => .f64,
        .f32 => .f32,
        else => unreachable,
    };
}

const Writer = struct {
    buffer: []u8,
    len: usize = 0,

    fn byte(self: *Writer, value: u8) void {
        self.buffer[self.len] = value;
        self.len += 1;
    }

    fn put(self: *Writer, bytes: []const u8) void {
        @memcpy(self.buffer[self.len..][0..bytes.len], bytes);
        self.len += bytes.len;
    }

    fn op(self: *Writer, code: wasm.Opcode) void {
        self.byte(@backingInt(code));
    }

    fn uint(self: *Writer, value: usize) void {
        var n = value;
        while (n >= 128) : (n >>= 7) self.byte(@as(u8, @truncate(n)) | 0x80);
        self.byte(@intCast(n));
    }

    fn sized(self: *Writer) usize {
        const start = self.len;
        self.put(&.{ 0, 0, 0, 0, 0 });
        return start;
    }

    fn finish(self: *Writer, start: usize) void {
        std.leb.writeUnsignedFixed(5, self.buffer[start..][0..5], @intCast(self.len - start - 5));
    }

    fn section(self: *Writer, tag: wasm.Section) usize {
        self.byte(@backingInt(tag));
        return self.sized();
    }

    fn name(self: *Writer, value: []const u8) void {
        self.uint(value.len);
        self.put(value);
    }

    fn reference(self: *Writer, operation: wasm.Opcode, index: usize) void {
        self.op(operation);
        self.uint(index);
    }

    fn kind(self: *Writer, value: p.Kind) void {
        self.byte(@backingInt(valueType(value)));
    }
};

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
    int_kind: p.Kind,
    float_kind: p.Kind,
    locals: [2 * max_instructions]p.Kind = undefined,
    local_count: usize = 0,
    returns: [max_results]u16 = undefined,
    return_count: usize = 0,
    imports: [std.meta.tags(Kernel).len]Kernel = undefined,
    import_count: usize = 0,
    sincos_buffer: ?usize = null,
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
            .fadd, .fsub, .fmul, .fdiv => {
                const right = try self.floats.pop();
                self.code.reference(.local_get, try self.floats.pop());
                self.code.reference(.local_get, right);
                self.code.op(switch (op) {
                    .fadd => self.floatOpcode(.f32_add, .f64_add),
                    .fsub => self.floatOpcode(.f32_sub, .f64_sub),
                    .fmul => self.floatOpcode(.f32_mul, .f64_mul),
                    .fdiv => self.floatOpcode(.f32_div, .f64_div),
                    else => unreachable,
                });
                self.store(self.float_kind);
            },
            .sqrt => {
                self.code.reference(.local_get, try self.floats.pop());
                self.code.op(self.floatOpcode(.f32_sqrt, .f64_sqrt));
                self.store(self.float_kind);
            },
            inline .sin, .cos, .exp, .log, .cbrt => |kernel_word| {
                self.code.reference(.local_get, try self.floats.pop());
                self.code.reference(.call, self.importKernel(@field(Kernel, @tagName(kernel_word))));
                self.store(self.float_kind);
            },
            .sincos => try self.pairedTrig(),
            else => return error.NotLowerable,
        }
    }

    fn instruction(self: *Lowering, value: p.Instruction) Error!void {
        switch (value) {
            .param => |index| self.stack(self.params[index]).push(index),
            .word => |op| try self.word(op),
            .int => |number| {
                if (self.int_kind == .u32) {
                    var encoded: [5]u8 = undefined;
                    std.leb.writeSignedFixed(5, &encoded, @as(i32, @bitCast(@as(u32, @intCast(number)))));
                    self.code.op(.i32_const);
                    self.code.put(&encoded);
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
                    var encoded: [8]u8 = undefined;
                    std.mem.writeInt(u64, &encoded, @bitCast(number), .little);
                    self.code.op(.f64_const);
                    self.code.put(&encoded);
                }
                self.store(self.float_kind);
            },
            else => return error.NotLowerable,
        }
    }

    fn module(self: *const Lowering, output: []u8) usize {
        var w: Writer = .{ .buffer = output };
        w.put("\x00asm\x01\x00\x00\x00");
        const types = w.section(.type);
        const has_imports = self.import_count > 0;
        const paired = self.sincos_buffer != null;
        const entry_type: u8 = if (paired) 4 else @intFromBool(has_imports);
        w.uint(1 + @as(usize, entry_type));
        if (has_imports) {
            w.put(&.{ 0x60, 1 });
            w.kind(self.float_kind);
            w.byte(1);
            w.kind(self.float_kind);
        }
        if (paired) {
            w.put(&.{ 0x60, 0, 1, @backingInt(wasm.Valtype.i32) });
            w.put(&.{ 0x60, 3 });
            w.kind(self.float_kind);
            w.put(&.{ @backingInt(wasm.Valtype.i32), @backingInt(wasm.Valtype.i32), 0 });
            w.put(&.{ 0x60, 0, 0 });
        }
        w.byte(0x60);
        w.uint(self.params.len);
        for (self.params) |kind| w.kind(kind);
        w.uint(self.outputs.len);
        for (self.outputs) |kind| w.kind(@fromBackingInt(@intCast(kind)));
        w.finish(types);
        if (has_imports) {
            const imports = w.section(.import);
            w.uint(self.import_count + @intFromBool(paired));
            for (self.imports[0..self.import_count]) |kind| {
                w.name("math");
                w.name(switch (kind) {
                    inline else => |k| k.importName(self.float_kind == .f32),
                });
                w.put(&.{ @backingInt(wasm.ExternalKind.function), kind.signature() });
            }
            if (paired) {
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
        if (paired) {
            const globals = w.section(.global);
            w.put(&.{ 1, @backingInt(wasm.Valtype.i32), 1, @backingInt(wasm.Opcode.i32_const), 0 });
            w.op(.end);
            w.finish(globals);
        }
        const exports = w.section(.@"export");
        w.byte(1);
        w.name("run");
        w.byte(@backingInt(wasm.ExternalKind.function));
        w.uint(self.import_count);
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
        w.put(self.code.buffer[0..self.code.len]);
        for (self.returns[0..self.return_count]) |index| w.reference(.local_get, index);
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

pub fn encode(program: *const p.Program, outputs: []const u8, buffer: []u8) Error!usize {
    if (@import("options").c_rounding or program.count > max_instructions or
        (program.types.precision != .f32 and program.types.precision != .f64))
        return error.NotLowerable;
    // Paired sincos emits at most 32 bytes and two local declarations.
    var code: [max_instructions * 32]u8 = undefined;
    var lowering: Lowering = .{
        .code = .{ .buffer = &code },
        .params = program.kinds[0..program.arity],
        .outputs = outputs,
        .int_kind = program.types.intKind(),
        .float_kind = program.types.floatKind(),
    };
    for (program.instructions[0..program.count]) |instruction| try lowering.instruction(instruction);
    if (lowering.return_count != outputs.len or lowering.ints.len != 0 or lowering.floats.len != 0) return error.ResultShape;
    return lowering.module(buffer);
}
