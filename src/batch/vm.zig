const std = @import("std");
const p = @import("program.zig");
const matrix = @import("matrix.zig");
const random = @import("random.zig");
const rounding = @import("rounding.zig");
const packing = @import("packing.zig");
const integer = @import("integer.zig");
const kernels = @import("kernels.zig");

const storage = @import("storage.zig");
pub const Results = storage.Results;
pub const Matrices = storage.Matrices;

pub fn evaluate(
    program: *const p.Program,
    args: []const p.Value,
    data: []const f64,
    matrices: *Matrices,
    seed: u64,
    stream: u64,
    secure_seed: ?*const [32]u8,
    results: *Results,
) p.Status {
    return switch (@as(u2, @truncate(@as(u8, @bitCast(program.types))))) {
        0 => evaluateTyped(i64, f64, program, args, data, matrices, seed, stream, secure_seed, results),
        1 => evaluateTyped(u32, f64, program, args, data, matrices, seed, stream, secure_seed, results),
        2 => evaluateTyped(i64, f32, program, args, data, matrices, seed, stream, secure_seed, results),
        3 => evaluateTyped(u32, f32, program, args, data, matrices, seed, stream, secure_seed, results),
    };
}

fn evaluateTyped(
    comptime Int: type,
    comptime Float: type,
    program: *const p.Program,
    args: []const p.Value,
    data: []const f64,
    matrices: *Matrices,
    seed: u64,
    stream: u64,
    secure_seed: ?*const [32]u8,
    results: *Results,
) p.Status {
    var vm: Machine(Int, Float) = .{
        .data = data,
        .matrices = matrices,
        .results = results,
        .seed = seed,
        .stream = stream,
        .secure_seed = secure_seed,
    };
    defer if (vm.secure_initialized) std.crypto.secureZero(u8, std.mem.asBytes(&vm.secure));
    if (comptime p.pack_expressions and Float == f64) {
        if (program.has_pairings) return execute(Int, Float, true, program, args, &vm);
    }
    return execute(Int, Float, false, program, args, &vm);
}

fn Loop(comptime Int: type) type {
    return struct {
        remaining: u32 = p.max_repeats,
        index: Int = 0,
        limit: Int = 0,

        fn again(self: *@This()) bool {
            self.remaining -= 1;
            return self.remaining != 0;
        }

        fn advance(self: *@This(), step: Int) bool {
            const distance = self.limit -% self.index;
            const crossed = if (Int == u32)
                distance != 0 and step >= distance
            else blk: {
                // Bias the limit to the signed boundary to detect a crossing.
                const biased = (self.index -% self.limit) ^ std.math.minInt(Int);
                break :blk @addWithOverflow(biased, step)[1] != 0;
            };
            self.index +%= step;
            return crossed;
        }
    };
}

fn execute(comptime Int: type, comptime Float: type, comptime use_packing: bool, program: *const p.Program, args: []const p.Value, vm: *Machine(Int, Float)) p.Status {
    var ip: usize = 0;
    var frames: [p.max_depth]Loop(Int) = undefined;
    var depth: usize = 0;
    forLoop: while (ip < program.count) {
        if (comptime use_packing) {
            const pair = program.pairings[ip];
            const length: usize = pair.length;
            const cost: u32 = 2 * @as(u32, pair.length);
            // The scalar path reports the original first error if any bound
            // would be crossed partway through these instructions.
            if (length != 0 and vm.nf + pair.peak <= p.max_stack and
                vm.results.cells.len - vm.results.count >= 2 and vm.charge(cost))
            {
                const lanes = packing.evaluate(program.instructions[ip..][0 .. length - 1], program.instructions[ip + length ..][0 .. length - 1], args);
                _ = vm.results.emit(.float, @bitCast(lanes[0]));
                _ = vm.results.emit(.float, @bitCast(lanes[1]));
                ip += 2 * length;
                continue;
            }
        }
        if (!vm.charge(1)) return .work_limit;
        const instruction = program.instructions[ip];
        ip += 1;
        switch (instruction) {
            .int => |value| {
                const status = vm.pushInt(@intCast(value));
                if (status != .ok) return status;
            },
            .float => |value| {
                const status = vm.pushFloat(@floatCast(value));
                if (status != .ok) return status;
            },
            .param => |slot| {
                const status = vm.push(args[slot]);
                if (status != .ok) return status;
            },
            .word => |word| {
                const status = vm.word(word);
                if (status != .ok) return status;
            },
            .control => |op| switch (op.word) {
                .times => {
                    if (vm.ni == 0) return .underflow;
                    const n = vm.popInt();
                    if (n < 0 or n > p.max_repeats) return .loop_limit;
                    if (n == 0) {
                        ip = op.target;
                        continue :forLoop;
                    }
                    frames[depth] = .{ .remaining = @intCast(n) };
                    depth += 1;
                },
                .end => if (frames[depth - 1].again()) {
                    ip = op.target;
                } else {
                    depth -= 1;
                },
                .@"if" => {
                    if (vm.ni == 0) return .underflow;
                    if (vm.popInt() == 0) ip = op.target;
                },
                .@"else", .repeat => ip = op.target,
                .then => {},
                .begin => {
                    frames[depth] = .{};
                    depth += 1;
                },
                .until => {
                    if (vm.ni == 0) return .underflow;
                    if (vm.popInt() != 0) {
                        depth -= 1;
                    } else {
                        if (!frames[depth - 1].again()) return .loop_limit;
                        ip = op.target;
                    }
                },
                .@"while" => {
                    if (vm.ni == 0) return .underflow;
                    if (vm.popInt() == 0) {
                        depth -= 1;
                        ip = op.target;
                    } else {
                        const frame = &frames[depth - 1];
                        if (frame.remaining == 0) return .loop_limit;
                        frame.remaining -= 1;
                    }
                },
                .do => {
                    if (vm.ni < 2) return .underflow;
                    const start = vm.popInt();
                    frames[depth] = .{ .index = start, .limit = vm.popInt() };
                    depth += 1;
                },
                .loop, .@"+loop" => {
                    const frame = &frames[depth - 1];
                    const done = if (op.word == .loop) done: {
                        frame.index +%= 1;
                        break :done frame.index == frame.limit;
                    } else done: {
                        if (vm.ni == 0) return .underflow;
                        const step = vm.popInt();
                        if (step == 0) return .loop_limit;
                        break :done frame.advance(step);
                    };
                    if (done) {
                        depth -= 1;
                    } else {
                        if (!frame.again()) return .loop_limit;
                        ip = op.target;
                    }
                },
                .i => {
                    const status = vm.pushInt(frames[depth - 1 - op.target].index);
                    if (status != .ok) return status;
                },
            },
        }
    }
    return if (vm.ni == 0 and vm.nf == 0) .ok else .final_shape;
}

fn Machine(comptime Int: type, comptime Float: type) type {
    return struct {
        const Self = @This();
        const IntBits = @Int(.unsigned, @bitSizeOf(Int));
        const FloatBits = @Int(.unsigned, @bitSizeOf(Float));
        data: []const f64,
        matrices: *Matrices,
        results: *Results,
        seed: u64,
        stream: u64,
        secure_seed: ?*const [32]u8,
        remaining: u32 = p.max_work,
        ints: [p.max_stack]Int = undefined,
        floats: [p.max_stack]Float = undefined,
        ni: usize = 0,
        nf: usize = 0,
        fast_initialized: bool = false,
        fast: std.Random.Xoshiro256 = undefined,
        secure_initialized: bool = false,
        secure: random.Secure = undefined,

        fn charge(self: *Self, cost: u32) bool {
            if (cost > self.remaining) return false;
            self.remaining -= cost;
            return true;
        }

        fn push(self: *Self, value: p.Value) p.Status {
            return switch (value) {
                .int => |n| self.pushInt(@intCast(n)),
                .float => |n| self.pushFloat(@floatCast(n)),
            };
        }

        fn pushInt(self: *Self, value: Int) p.Status {
            if (self.ni == p.max_stack) return .overflow;
            self.ints[self.ni] = value;
            self.ni += 1;
            return .ok;
        }

        fn pushFloat(self: *Self, value: Float) p.Status {
            if (self.nf == p.max_stack) return .overflow;
            self.floats[self.nf] = value;
            self.nf += 1;
            return .ok;
        }

        fn popInt(self: *Self) Int {
            self.ni -= 1;
            return self.ints[self.ni];
        }

        fn word(self: *Self, op: p.Word) p.Status {
            @setFloatMode(.strict);
            switch (op) {
                .@"." => {
                    if (self.ni == 0) return .underflow;
                    return self.results.emit(if (Int == u32) .u32 else .int, @as(IntBits, @bitCast(self.popInt())));
                },
                .@"f." => {
                    if (self.nf == 0) return .underflow;
                    self.nf -= 1;
                    return self.results.emit(if (Float == f32) .f32 else .float, @as(FloatBits, @bitCast(self.floats[self.nf])));
                },
                .add, .sub, .mul => {
                    if (self.ni < 2) return .underflow;
                    const b = self.popInt();
                    const a = &self.ints[self.ni - 1];
                    const checked = switch (op) {
                        .add => @addWithOverflow(a.*, b),
                        .sub => @subWithOverflow(a.*, b),
                        .mul => @mulWithOverflow(a.*, b),
                        else => unreachable,
                    };
                    if (checked[1] != 0) return .overflow;
                    a.* = checked[0];
                },
                .div, .div_floor, .div_ceil, .div_nearest_even => {
                    if (self.ni < 2) return .underflow;
                    const b = self.popInt();
                    const a = &self.ints[self.ni - 1];
                    if (b == 0) return .divide_zero;
                    if (comptime Int == i64) {
                        if (a.* == std.math.minInt(i64) and b == -1) return .overflow;
                    }
                    a.* = if (op == .div) @divTrunc(a.*, b) else rounding.divide(a.*, b, op);
                },
                .@"<", .@">", .@"<>", .@"=", .@"and", .band, .@"or", .bor, .xor, .bxor, .@"<<", .@">>", .@"**" => {
                    if (self.ni < 2) return .underflow;
                    const b = self.popInt();
                    const a = &self.ints[self.ni - 1];
                    a.* = integer.binary(Int, op, a.*, b, &self.remaining) catch |err| return integer.status(err);
                },
                .expect => {
                    if (self.ni < 2) return .underflow;
                    const expected = self.popInt();
                    if (self.ints[self.ni - 1] != expected) return .expectation_failed;
                },
                .not, .bnot, .@"0<>", .@"2*", .@"2/" => {
                    if (self.ni == 0) return .underflow;
                    const a = &self.ints[self.ni - 1];
                    a.* = integer.unary(Int, op, a.*) catch |err| return integer.status(err);
                },
                .select => {
                    if (self.ni < 3) return .underflow;
                    const flag = self.popInt();
                    const no = self.popInt();
                    const yes = &self.ints[self.ni - 1];
                    yes.* = if (flag != 0) yes.* else no;
                },
                .fselect => {
                    if (self.ni == 0 or self.nf < 2) return .underflow;
                    const flag = self.popInt();
                    self.nf -= 1;
                    const no = self.floats[self.nf];
                    const yes = &self.floats[self.nf - 1];
                    yes.* = if (flag != 0) yes.* else no;
                },
                .dup, .drop, .swap => {
                    if (self.ni < (if (op == .swap) @as(usize, 2) else 1)) return .underflow;
                    const a = &self.ints[self.ni - 1];
                    switch (op) {
                        .dup => return self.pushInt(a.*),
                        .drop => self.ni -= 1,
                        .swap => std.mem.swap(Int, a, &self.ints[self.ni - 2]),
                        else => unreachable,
                    }
                },
                .fadd, .fsub, .fmul, .fdiv => {
                    if (self.nf < 2) return .underflow;
                    self.nf -= 1;
                    const b = self.floats[self.nf];
                    const a = &self.floats[self.nf - 1];
                    a.* = switch (op) {
                        .fadd => a.* + b,
                        .fsub => a.* - b,
                        .fmul => a.* * b,
                        .fdiv => a.* / b,
                        else => unreachable,
                    };
                },
                .atan2, .atan2_nan => {
                    if (comptime Float != f64) return .arg_type;
                    if (self.nf < 2) return .underflow;
                    self.nf -= 1;
                    const x = self.floats[self.nf];
                    const y = &self.floats[self.nf - 1];
                    const result = kernels.angle(y.*, x);
                    if (std.math.isNan(result)) {
                        @branchHint(.unlikely);
                        if (op == .atan2 and std.math.isFinite(y.*) and std.math.isFinite(x)) return .unresolved_rounding;
                    }
                    y.* = result;
                },
                .sin, .cos, .acos, .asin, .atan, .sin32, .cos32, .exp32, .log32 => {
                    if (self.nf == 0) return .underflow;
                    const top = &self.floats[self.nf - 1];
                    top.* = kernels.unary(Float, op, top.*);
                },
                .sincos => {
                    if (self.nf == 0) return .underflow;
                    if (self.nf == p.max_stack) return .overflow;
                    const cosine = &self.floats[self.nf - 1];
                    kernels.paired(Float, cosine.*, &self.floats[self.nf], cosine);
                    self.nf += 1;
                },
                .fdup, .fdrop, .fswap => {
                    if (self.nf < (if (op == .fswap) @as(usize, 2) else 1)) return .underflow;
                    const a = &self.floats[self.nf - 1];
                    switch (op) {
                        .fdup => return self.pushFloat(a.*),
                        .fdrop => self.nf -= 1,
                        .fswap => std.mem.swap(Float, a, &self.floats[self.nf - 2]),
                        else => unreachable,
                    }
                },
                .to_float => {
                    if (self.ni == 0) return .underflow;
                    return self.pushFloat(@floatFromInt(self.popInt()));
                },
                .to_int, .to_int_floor, .to_int_ceil, .to_int_nearest_even => {
                    if (self.nf == 0) return .underflow;
                    self.nf -= 1;
                    const n: f64 = self.floats[self.nf];
                    if (!(n >= -0x1p63 and n < 0x1p63)) return .conversion;
                    const value: i64 = switch (op) {
                        .to_int => @intFromFloat(n),
                        .to_int_floor => @intFromFloat(@floor(n)),
                        .to_int_ceil => @intFromFloat(@ceil(n)),
                        .to_int_nearest_even => rounding.nearestEven(n),
                        else => unreachable,
                    };
                    return self.pushInt(std.math.cast(Int, value) orelse return .conversion);
                },
                .dot => {
                    if (self.ni < 3) return .underflow;
                    const n = self.popInt();
                    const b = matrixOffset(self.popInt());
                    const a = matrixOffset(self.popInt());
                    if (n < 0 or n > p.max_output) return .matrix_bounds;
                    const len: usize = @intCast(n);
                    const av = self.matrices.range(self.data, a, len) orelse return .matrix_bounds;
                    const bv = self.matrices.range(self.data, b, len) orelse return .matrix_bounds;
                    if (!self.charge(@intCast(len))) return .work_limit;
                    return self.pushFloat(@floatCast(matrix.dot(av, bv)));
                },
                .matmul => return self.multiply(),
                .prng_bits,
                .csprng_bits,
                .prng,
                .csprng,
                .prng_normal12,
                .csprng_normal12,
                .prng_triangular,
                .csprng_triangular,
                .prng_beta22,
                .csprng_beta22,
                .prng_exp,
                .csprng_exp,
                => return self.draw(op),
            }
            return .ok;
        }

        fn matrixOffset(value: Int) i64 {
            return if (Int == u32) @as(i32, @bitCast(value)) else value;
        }

        fn multiply(self: *Self) p.Status {
            if (self.ni < 5) return .underflow;
            const n = self.popInt();
            const k = self.popInt();
            const m = self.popInt();
            const b = matrixOffset(self.popInt());
            const a = matrixOffset(self.popInt());
            if (m <= 0 or k <= 0 or n <= 0 or m > 64 or k > 64 or n > 64) return .matrix_bounds;
            const rows: usize = @intCast(m);
            const inner: usize = @intCast(k);
            const cols: usize = @intCast(n);
            const av = self.matrices.range(self.data, a, rows * inner) orelse return .matrix_bounds;
            const bv = self.matrices.range(self.data, b, inner * cols) orelse return .matrix_bounds;
            const len = rows * cols;
            if (!self.charge(@intCast(len * (inner + 1)))) return .work_limit;
            const dest = self.matrices.active ^ 1;
            matrix.multiply(av, bv, self.matrices.buffers[dest][0..len], rows, inner, cols);
            self.matrices.active = dest;
            self.matrices.count = len;
            return self.pushInt(@intCast(len));
        }

        fn next(self: *Self, secure: bool) u64 {
            if (secure) return self.secure.next();
            return self.fast.next();
        }

        fn draw(self: *Self, op: p.Word) p.Status {
            @setFloatMode(.strict);
            const secure = switch (op) {
                .csprng, .csprng_bits, .csprng_normal12, .csprng_triangular, .csprng_beta22, .csprng_exp => true,
                else => false,
            };
            const draws: u32 = switch (op) {
                .prng_normal12, .csprng_normal12 => 12,
                .prng_triangular, .csprng_triangular => 2,
                .prng_beta22, .csprng_beta22 => 3,
                else => 1,
            };
            if (secure and !self.secure_initialized) {
                const seed = self.secure_seed orelse return .missing_seed;
                if (!self.charge(64)) return .work_limit;
                self.secure = random.Secure.init(seed, self.stream);
                self.secure_initialized = true;
            } else if (!secure and !self.fast_initialized) {
                self.fast = random.fast(self.seed, self.stream);
                self.fast_initialized = true;
            }
            if (!self.charge(draws * @as(u32, if (secure) 8 else 1))) return .work_limit;
            const x = self.next(secure);
            switch (op) {
                .prng_bits, .csprng_bits => return self.pushInt(@bitCast(@as(IntBits, @truncate(x)))),
                .prng_exp, .csprng_exp => {
                    const u: f32 = @as(f32, @floatFromInt((x >> 40) + 1)) * 0x1p-24;
                    return self.pushFloat(-@as(Float, kernels.log32(u)));
                },
                else => {},
            }
            const first = uniform(x);
            const result = switch (op) {
                .prng, .csprng => first,
                .prng_triangular, .csprng_triangular => (first + uniform(self.next(secure))) * 0.5,
                .prng_beta22, .csprng_beta22 => blk: {
                    const y = uniform(self.next(secure));
                    const z = uniform(self.next(secure));
                    break :blk @max(@min(first, y), @min(@max(first, y), z));
                },
                .prng_normal12, .csprng_normal12 => blk: {
                    var sum = first;
                    for (1..12) |_| sum += uniform(self.next(secure));
                    break :blk sum - 6;
                },
                else => unreachable,
            };
            return self.pushFloat(result);
        }

        fn uniform(x: u64) Float {
            return if (Float == f64) random.uniform(x) else @as(f32, @floatFromInt(x >> 40)) * 0x1p-24;
        }
    };
}
