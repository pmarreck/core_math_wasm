const std = @import("std");
const p = @import("program.zig");
const regs = @import("registers.zig");
const ops = @import("row-ops.zig");
const module = @import("register-module.zig");
const Kernel = @import("lower-kernels.zig").Kernel;
const Sums = @import("register-sums.zig").Sums;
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

    fn reserve(self: *Stack) Cell {
        const index = self.next;
        self.next += 1;
        return @intCast(index);
    }

    fn save(self: *Stack, w: *Writer) Cell {
        const index = self.reserve();
        w.reference(.local_set, index);
        return index;
    }

    fn join(self: *Stack, w: *Writer) Stack {
        var joined = self.*;
        for (self.cells[0..self.len], joined.cells[0..joined.len]) |source, *target| {
            w.reference(.local_get, source);
            target.* = self.save(w);
        }
        return joined;
    }

    fn useJoin(self: *Stack, w: *Writer, joined: Stack, stopped: bool) Error!void {
        if (!stopped) {
            if (self.len != joined.len) return error.ResultShape;
            for (self.cells[0..self.len], joined.cells[0..joined.len]) |source, target| {
                w.reference(.local_get, source);
                w.reference(.local_set, target);
            }
        }
        self.cells = joined.cells;
        self.len = joined.len;
    }
};

const Layout = struct {
    float: regs.Bank,
    stride: usize,
    banks: regs.Banks,
    width: u8,
    uniform: regs.Mask,
    used_uniform: regs.Mask = 0,
    has_float: bool = false,
    has_int: bool = false,
    imports: []const Kernel = &.{},
    debug: bool = false,
    fold_stores: Sums = .{},
    sum_first: usize = 0,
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
        ops.memarg(w, if (bank == .f32) 2 else 3, access.offset(self.layout.stride, self.layout.banks));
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
        ops.memarg(self.w, if (bank == .f32) 2 else 3, access.offset(self.layout.stride, self.layout.banks));
        self.layout.fold_stores.foldStore(self.w, access, value, self.layout.sum_first, self.vector);
        cached.* = value;
    }

    fn call(self: *Expression, kernel: Kernel) Error!void {
        const index = std.mem.indexOfScalar(Kernel, self.layout.imports, kernel).?;
        const value = try self.floats.pop();
        const w = self.w;
        if (kernel == .sincos) {
            if (w.buffer.len - w.len < 256) return error.NotLowerable;
            if (self.vector) {
                const sine = self.floats.reserve();
                const cosine = self.floats.reserve();
                module.pairedVectors(w, self.layout.float == .f64, index, value, .{ sine, cosine }, first_value);
                self.floats.push(cosine);
                self.floats.push(sine);
            } else {
                w.reference(.local_get, value);
                w.reference(.call, index);
                const cosine = self.floats.save(w);
                const sine = self.floats.save(w);
                self.floats.push(cosine);
                self.floats.push(sine);
            }
            return;
        }
        if (self.vector) {
            const wide = self.layout.float == .f64;
            for (0..16 / self.layout.width) |lane| {
                w.reference(.local_get, value);
                ops.simd(w, if (wide) .f64x2_extract_lane else .f32x4_extract_lane);
                w.byte(@intCast(lane));
                w.reference(.call, index);
                if (lane == 0) {
                    ops.simd(w, if (wide) .f64x2_splat else .f32x4_splat);
                } else {
                    ops.simd(w, if (wide) .f64x2_replace_lane else .f32x4_replace_lane);
                    w.byte(@intCast(lane));
                }
            }
        } else {
            w.reference(.local_get, value);
            w.reference(.call, index);
        }
        self.floats.push(self.floats.save(w));
    }

    fn predicate(self: *Expression, word: p.Word) Error!void {
        const w = self.w;
        const wide = self.layout.float == .f64;
        const right = try self.floats.pop();
        if (!self.vector) w.put(&.{ @backingInt(wasm.Opcode.i32_const), 0 });
        if (word == .fisfinite) {
            w.reference(.local_get, right);
            ops.floatArithmetic(w, .fabs, wide, self.vector);
            ops.constant(w, std.math.inf(f64), wide, self.vector);
            ops.compare(w, .@"f<", wide, self.vector);
        } else {
            const left = if (word == .fisnan) right else try self.floats.pop();
            w.reference(.local_get, left);
            w.reference(.local_get, right);
            ops.compare(w, if (word == .fisnan) .@"f<>" else word, wide, self.vector);
        }
        if (!self.vector) {
            w.op(.i32_sub);
            w.op(.i64_extend_i32_s);
        }
        self.ints.push(self.ints.save(w));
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
                .fadd, .fsub, .fmul, .fdiv, .fmin, .fmax, .sqrt, .fneg, .fabs, .floor, .ceil, .ftrunc, .fnearest => {
                    const right = try self.floats.pop();
                    switch (word) {
                        .fadd, .fsub, .fmul, .fdiv, .fmin, .fmax => w.reference(.local_get, try self.floats.pop()),
                        else => {},
                    }
                    w.reference(.local_get, right);
                    ops.floatArithmetic(w, word, self.layout.float == .f64, self.vector);
                    self.floats.push(self.floats.save(w));
                },
                .wrap_add, .wrap_sub, .wrap_mul => {
                    const right = try self.ints.pop();
                    w.reference(.local_get, try self.ints.pop());
                    w.reference(.local_get, right);
                    ops.wrappingArithmetic(w, word, false, self.vector);
                    self.ints.push(self.ints.save(w));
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
                .@"f<", .@"f<=", .@"f>", .@"f>=", .@"f=", .@"f<>", .fisnan, .fisfinite => try self.predicate(word),
                .fselect, .select => {
                    const flag = try self.ints.pop();
                    const cells = if (word == .fselect) &self.floats else &self.ints;
                    const no = try cells.pop();
                    w.reference(.local_get, try cells.pop());
                    w.reference(.local_get, no);
                    w.reference(.local_get, flag);
                    ops.truth(w, self.vector);
                    if (self.vector) ops.simd(w, .v128_bitselect) else w.op(.select);
                    cells.push(cells.save(w));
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
                else => try self.call(Kernel.forRegister(word) orelse return error.NotLowerable),
            },
            else => return error.NotLowerable,
        }
    }

    // True means every path through the sequence returns from the frame.
    fn sequence(self: *Expression, instructions: []const p.Instruction, start: usize, end: usize) Error!bool {
        var cursor = start;
        while (cursor < end) : (cursor += 1) {
            const ins = instructions[cursor];
            if (self.w.buffer.len - self.w.len < 128) return error.NotLowerable;
            if (ins != .control) {
                try self.instruction(ins);
                continue;
            }
            if (ins.control.word == .dump) {
                try self.checkScratch();
                module.dump(self.w, row, self.layout.imports.len, self.layout.width,
                    self.ints.cells[0..self.ints.len], self.floats.cells[0..self.floats.len]);
                return true;
            }
            if (ins.control.word != .@"if") return error.NotLowerable;
            const otherwise = ins.control.target - 1;
            const finished = instructions[otherwise].control.target - 1;
            if (try self.branch(instructions, cursor + 1, otherwise, finished)) return true;
            cursor = finished;
        }
        return false;
    }

    fn branch(self: *Expression, instructions: []const p.Instruction, start: usize, otherwise: usize, finished: usize) Error!bool {
        const w = self.w;
        w.reference(.local_get, try self.ints.pop());
        ops.truth(w, false);
        w.emptyBlock(.@"if");
        const prior_float = self.floats;
        const prior_int = self.ints;
        const prior_cache = self.cached;
        const yes_stops = try self.sequence(instructions, start, otherwise);
        try self.checkScratch();
        const floats = if (yes_stops) self.floats else self.floats.join(w);
        const ints = if (yes_stops) self.ints else self.ints.join(w);
        w.op(.@"else");
        // The else branch starts with the original stacks but allocates
        // new locals. The join locals have one assignment in each arm.
        self.floats = .{ .cells = prior_float.cells, .len = prior_float.len, .next = self.floats.next };
        self.ints = .{ .cells = prior_int.cells, .len = prior_int.len, .next = self.ints.next };
        self.cached = prior_cache;
        const no_stops = try self.sequence(instructions, otherwise + 1, finished);
        try self.checkScratch();
        if (!yes_stops) {
            try self.floats.useJoin(w, floats, no_stops);
            try self.ints.useJoin(w, ints, no_stops);
        }
        w.op(.end);
        for (&self.cached, 0..) |*cached, slot| {
            if (self.layout.used_uniform & (@as(regs.Mask, 1) << @as(u5, @intCast(slot))) == 0)
                cached.* = null;
        }
        return yes_stops and no_stops;
    }

    fn checkScratch(self: *const Expression) Error!void {
        if (self.w.buffer.len - self.w.len < 128 + 8 * (self.floats.len + self.ints.len))
            return error.NotLowerable;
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
    locals_per_stack: usize,
) Error!void {
    if (count == 0) return;
    var expr: Expression = .{
        .w = w,
        .layout = layout,
        .vector = group != 1,
        .floats = .{ .next = first },
        .ints = .{ .next = first + if (layout.has_float) locals_per_stack else @as(usize, 0) },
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
    const stops = try expr.sequence(instructions, 0, instructions.len);
    if (!stops and (expr.floats.len != 0 or expr.ints.len != 0)) return error.ResultShape;
    if (repeated and !stops) {
        w.reference(.local_get, row);
        w.i32Constant(@intCast(group * layout.width));
        w.op(.i32_add);
        w.reference(.local_tee, row);
        w.i32Constant(@intCast((start + count) * layout.width));
        w.op(.i32_lt_u);
        w.reference(.br_if, 0);
    }
    if (repeated) w.op(.end);
}

pub fn encode(program: *const p.Program, lanes: usize, uniform: regs.Mask, use_simd: bool, banks: regs.Banks, sums: Sums, buffer: []u8) Error!usize {
    if (program.arity != 0 or program.count > max_instructions or program.types.c_rounding != .nearest_even)
        return error.NotLowerable;
    const float: regs.Bank = switch (program.types.precision) {
        .f32 => .f32,
        .f64 => .f64,
        else => return error.NotLowerable,
    };
    if (sums.count != 0 and banks & regs.Bank.f64.bit() == 0) return error.ArgumentType;
    const instructions = program.instructions[0..program.count];
    var layout: Layout = .{
        .float = float,
        .width = 8,
        .stride = std.mem.alignForward(usize, lanes, 4),
        .uniform = uniform,
        .banks = banks,
    };
    for (std.enums.values(regs.Bank)) |bank| {
        if (banks & bank.bit() == 0 and uniform >> @as(u5, @backingInt(bank)) * regs.bank_size & 0xff != 0)
            return error.ArgumentType;
    }
    var imports_buffer: [std.meta.tags(Kernel).len]Kernel = undefined;
    var import_count: usize = 0;
    var pairs: usize = 0;
    var branches: usize = 0;
    for (instructions) |ins| switch (ins) {
        .register => |access| {
            const bank = access.bank();
            if (banks & bank.bit() == 0) return error.ArgumentType;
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
        .control => |op| switch (op.word) {
            .@"if" => {
                branches += 1;
                layout.has_int = true;
            },
            .@"else", .then => {},
            .dump => layout.debug = true,
            else => return error.NotLowerable,
        },
        .word => |word| switch (word) {
            .@"f<", .@"f<=", .@"f>", .@"f>=", .@"f=", .@"f<>", .fisnan, .fisfinite => layout.has_int = true,
            else => if (Kernel.forRegister(word)) |kernel| {
                if (kernel == .sincos) pairs += 1;
                if (std.mem.indexOfScalar(Kernel, imports_buffer[0..import_count], kernel) == null) {
                    imports_buffer[import_count] = kernel;
                    import_count += 1;
                }
            },
        },
        else => {},
    };
    if (layout.debug and sums.count != 0) return error.NotLowerable;
    if (layout.has_int and program.types.intKind() != .int) return error.ArgumentType;
    layout.imports = imports_buffer[0..import_count];
    const narrow = float == .f32 and layout.has_float;
    if (narrow) layout.width = 4;
    const max_group: usize = 16 / layout.width;
    const group: usize = if (use_simd and !layout.debug and branches == 0 and lanes >= max_group and !(narrow and layout.has_int)) max_group else 1;
    const vector_rows = if (group == 1) 0 else lanes / group * group;
    const scalar_rows = lanes - vector_rows;
    const pages = regs.pages(layout.stride, banks);
    const buckets = @as(usize, @intFromBool(layout.has_float)) + @intFromBool(layout.has_int);
    const locals_per_stack = (instructions.len + pairs) * (1 + branches);
    const pair_temporary: usize = @intFromBool(vector_rows != 0 and pairs != 0);
    const first = first_value + pair_temporary;
    const fold_stores = sums.canFoldStores(lanes, instructions, branches);
    const sum_locals = if (fold_stores) sums.count else @as(usize, @intFromBool(sums.needsLocal(lanes)));

    var w: Writer = .{ .buffer = buffer };
    module.header(&w, pages, layout.imports, narrow, layout.debug, group, sums.count);
    const code = w.section(.code);
    w.byte(1);
    const body = w.sized();
    w.uint(1 + pair_temporary + (if (scalar_rows > 0) buckets else 0) + @intFromBool(vector_rows > 0 and buckets > 0) + @intFromBool(sum_locals > 0));
    w.put(&.{ 1, @backingInt(wasm.Valtype.i32) });
    if (pair_temporary != 0) locals(&w, 1, if (narrow) .f32 else .f64);
    if (scalar_rows > 0) {
        if (layout.has_float) locals(&w, locals_per_stack, if (narrow) .f32 else .f64);
        if (layout.has_int) locals(&w, locals_per_stack, .i64);
    }
    if (vector_rows > 0 and buckets > 0) locals(&w, locals_per_stack * buckets, .v128);
    const vector_first = first + if (scalar_rows > 0) locals_per_stack * buckets else @as(usize, 0);
    const sum_acc = vector_first + if (vector_rows > 0) locals_per_stack * buckets else @as(usize, 0);
    if (sum_locals > 0) locals(&w, sum_locals, .f64);
    if (fold_stores) layout.fold_stores = sums;
    layout.sum_first = sum_acc;
    try range(&w, layout, instructions, 0, vector_rows, group, vector_first, locals_per_stack);
    try range(&w, layout, instructions, vector_rows, scalar_rows, 1, first, locals_per_stack);
    if (fold_stores) {
        for (sum_acc..sum_acc + sums.count) |acc| w.reference(.local_get, acc);
    } else try sums.emit(&w, banks, layout.stride, lanes, row, sum_acc);
    w.op(.end);
    w.finish(body);
    w.finish(code);
    return w.len;
}

fn locals(w: *Writer, count: usize, kind: wasm.Valtype) void {
    w.uint(count);
    w.byte(@backingInt(kind));
}
