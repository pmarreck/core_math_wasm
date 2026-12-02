const std = @import("std");
const p = @import("program.zig");
const matrix = @import("matrix.zig");
const random = @import("random.zig");
const rounding = @import("rounding.zig");
const integer = @import("integer.zig");
const scaled = @import("scaled.zig");
const kernels = @import("kernels.zig");
const small_kernels = @import("../wasm/small-kernels.zig");
const storage = @import("storage.zig");
const format_output = @import("format-output.zig");
const text_stack = @import("text-stack.zig");
const short_float = @import("short-float.zig");
const wide_float = @import("wide-float.zig");
const wide_kernels = @import("../wasm/wide-kernels.zig");
const extended_kernels = @import("../wasm/extended-kernels.zig");
const wide_arithmetic = @import("wide-arithmetic.zig");
const directed = @import("../wasm/directed-rounding.zig");
const c_rounding = @import("options").c_rounding;

pub fn Machine(comptime Int: type, comptime Float: type) type {
    return struct {
        const Self = @This();
        const IntBits = @Int(.unsigned, @bitSizeOf(Int));
        const FloatBits = @Int(.unsigned, @bitSizeOf(Float));
        const Number = if (Float == u16) f64 else Float;
        const is_wide = Float == f80 or Float == f128;
        data: []const f64,
        matrices: *storage.Matrices,
        results: *storage.Results,
        seed: u64,
        stream: u64,
        secure_seed: ?*const [32]u8,
        short_format: if (Float == u16) short_float.Format else void,
        remaining: u32 = p.max_work,
        ints: [p.max_stack]Int = undefined,
        floats: [p.max_stack]Float = undefined,
        ni: usize = 0,
        nf: usize = 0,
        fast_initialized: bool = false,
        fast: std.Random.Xoshiro256 = undefined,
        secure_initialized: bool = false,
        secure: random.Secure = undefined,

        pub fn charge(self: *Self, cost: u32) bool {
            if (cost > self.remaining) return false;
            self.remaining -= cost;
            return true;
        }

        pub fn push(self: *Self, value: p.Value, high: u64) p.Status {
            return switch (value) {
                .int => |n| self.pushInt(@intCast(n)),
                .float => |n| if (Float == u16 or is_wide) .arg_type else self.pushFloat(@floatCast(n)),
                .short => |n| if (Float == u16) self.pushFloat(n) else .arg_type,
                .wide => |low| if (is_wide) self.pushFloat(@bitCast(@as(FloatBits, @truncate(wide_float.combine(low, high))))) else .arg_type,
            };
        }

        pub fn pushInt(self: *Self, value: Int) p.Status {
            if (self.ni == p.max_stack) return .overflow;
            self.ints[self.ni] = value;
            self.ni += 1;
            return .ok;
        }

        pub fn pushFloat(self: *Self, value: Float) p.Status {
            if (self.nf == p.max_stack) return .overflow;
            self.floats[self.nf] = value;
            self.nf += 1;
            return .ok;
        }

        pub fn popInt(self: *Self) Int {
            self.ni -= 1;
            return self.ints[self.ni];
        }

        inline fn toNumber(self: *const Self, value: Float) Number {
            return if (Float == u16) short_float.toFloat(self.short_format, value) else value;
        }

        inline fn fromNumber(self: *const Self, value: Number) Float {
            return if (Float == u16) short_float.fromFloat(self.short_format, value) else value;
        }

        inline fn floatKind(self: *const Self) p.Kind {
            if (Float == u16) return if (self.short_format == .b16) .b16 else .bf16;
            return switch (Float) {
                f32 => .f32,
                f64 => .float,
                f80 => .b80,
                f128 => .b128,
                else => unreachable,
            };
        }

        pub fn word(self: *Self, op: p.Word) p.Status {
            @setFloatMode(.strict);
            switch (op) {
                .@"." => {
                    if (self.ni == 0) return .underflow;
                    return self.results.emit(if (Int == u32) .u32 else .int, @as(IntBits, @bitCast(self.popInt())));
                },
                .@"f." => {
                    if (self.nf == 0) return .underflow;
                    self.nf -= 1;
                    const bits: FloatBits = @bitCast(self.floats[self.nf]);
                    if (is_wide) return self.results.emitWide(self.floatKind(), bits);
                    return self.results.emit(self.floatKind(), bits);
                },
                .fd1, .fd2 => self.results.text.destination = if (op == .fd1) .stdout else .stderr,
                .echo => return self.results.text.echo(Int, &self.ints, &self.ni, &self.remaining, self.results.count),
                .bom => if (self.results.text.mode == .utf16) return self.pushInt(text_stack.bom),
                .printf, .wprintf => return format_output.run(
                    Int,
                    Float,
                    &self.results.text,
                    if (op == .printf) .utf8 else .utf16,
                    &self.ints,
                    &self.ni,
                    self.floats[0..self.nf],
                    if (Float == u16) self.short_format else .b16,
                    &self.remaining,
                    self.results.count,
                ),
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
                .@"*/",
                .mul_div_floor,
                .mul_div_ceil,
                .mul_div_nearest_even,
                .@"*/mod",
                .mul_div_mod_floor,
                .mul_div_mod_ceil,
                .mul_div_mod_nearest_even,
                => return scaled.apply(Int, &self.ints, &self.ni, op),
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
                    const b = self.toNumber(self.floats[self.nf]);
                    const target = &self.floats[self.nf - 1];
                    const a = self.toNumber(target.*);
                    target.* = self.fromNumber(if (c_rounding and Float == f32) switch (op) {
                        .fadd => directed.cm_fadd_f32(a, b),
                        .fsub => directed.cm_fsub_f32(a, b),
                        .fmul => directed.cm_fmul_f32(a, b),
                        .fdiv => directed.cm_fdiv_f32(a, b),
                        else => unreachable,
                    } else switch (op) {
                        .fadd => a + b,
                        .fsub => a - b,
                        .fmul => if (is_wide) wide_arithmetic.multiply(a, b) else a * b,
                        .fdiv => if (is_wide) wide_arithmetic.divide(a, b) else a / b,
                        else => unreachable,
                    });
                },
                .atan2, .atan2_nan, .atan2pi, .atan2pi_nan => {
                    if (is_wide and (op == .atan2pi or op == .atan2pi_nan)) return .arg_type;
                    if (self.nf < 2) return .underflow;
                    self.nf -= 1;
                    const x = self.floats[self.nf];
                    const y = &self.floats[self.nf - 1];
                    const result = if (Float == f80)
                        extended_kernels.atan2(y.*, x)
                    else if (Float == f128)
                        wide_kernels.atan2(y.*, x)
                    else if (Float == u16)
                        kernels.binaryShort(self.short_format, op, y.*, x)
                    else
                        kernels.binary(Float, op, y.*, x);
                    if ((Float == f64 or Float == f80) and std.math.isNan(result)) {
                        @branchHint(.unlikely);
                        if ((op == .atan2 or op == .atan2pi) and std.math.isFinite(y.*) and std.math.isFinite(x))
                            return .unresolved_rounding;
                    }
                    y.* = result;
                },
                .compound => {
                    if (Float != u16 and Float != f32) return .arg_type;
                    if (self.nf < 2) return .underflow;
                    self.nf -= 1;
                    const y = self.floats[self.nf];
                    const x = &self.floats[self.nf - 1];
                    if (Float == u16) {
                        x.* = kernels.binaryShort(self.short_format, .compound, x.*, y);
                    } else {
                        const result = kernels.binary(Float, .compound, x.*, y);
                        if (std.math.isNan(result) and x.* >= -1 and std.math.isFinite(x.*) and std.math.isFinite(y))
                            return .unresolved_rounding;
                        x.* = result;
                    }
                },
                .hypot => {
                    if (self.nf < 2) return .underflow;
                    self.nf -= 1;
                    const x = &self.floats[self.nf - 1];
                    const y = self.floats[self.nf];
                    x.* = if (Float == f80)
                        extended_kernels.hypot(x.*, y)
                    else if (Float == f128)
                        wide_kernels.hypot(x.*, y)
                    else if (Float == u16)
                        kernels.binaryShort(self.short_format, .hypot, x.*, y)
                    else
                        kernels.binary(Float, .hypot, x.*, y);
                },
                .pow => {
                    if (Float == f128) return .arg_type;
                    if (self.nf < 2) return .underflow;
                    self.nf -= 1;
                    const exponent = self.floats[self.nf];
                    const base = &self.floats[self.nf - 1];
                    const result = if (Float == f80)
                        extended_kernels.pow(base.*, exponent)
                    else if (Float == u16)
                        kernels.binaryShort(self.short_format, .pow, base.*, exponent)
                    else
                        kernels.binary(Float, .pow, base.*, exponent);
                    if ((Float == f64 or Float == f80) and std.math.isNan(result)) {
                        @branchHint(.unlikely);
                        if (std.math.isFinite(base.*) and std.math.isFinite(exponent) and
                            (base.* >= 0 or @trunc(exponent) == exponent)) return .unresolved_rounding;
                    }
                    base.* = result;
                },
                .sqrt => {
                    if (Float == f80) return .arg_type;
                    if (self.nf == 0) return .underflow;
                    const value = &self.floats[self.nf - 1];
                    value.* = if (Float == f128)
                        wide_kernels.sqrt(value.*)
                    else if (Float == u16)
                        small_kernels.sqrt(self.short_format, value.*)
                    else if (c_rounding and Float == f32)
                        directed.cm_sqrt_f32(value.*)
                    else
                        @sqrt(value.*);
                },
                .sin,
                .cos,
                .tan,
                .exp,
                .log,
                .acos,
                .asin,
                .atan,
                .cbrt,
                .rsqrt,
                .exp2,
                .expm1,
                .log1p,
                .log2,
                .log10,
                .acosh,
                .asinh,
                .atanh,
                .cosh,
                .sinh,
                .tanh,
                .sinpi,
                .cospi,
                .tanpi,
                .asinpi,
                .acospi,
                .atanpi,
                .exp10,
                .exp2m1,
                .exp10m1,
                .log2p1,
                .log10p1,
                .erf,
                .erfc,
                .lgamma,
                .tgamma,
                => {
                    if (Float == f80) switch (op) {
                        .cbrt, .rsqrt, .exp, .exp2, .log2 => {},
                        else => return .arg_type,
                    };
                    if (Float == f128) switch (op) {
                        .cbrt, .rsqrt, .exp, .exp2, .exp10, .expm1, .log, .sin, .cos, .tan, .asin, .acos, .atan => {},
                        else => return .arg_type,
                    };
                    if (self.nf == 0) return .underflow;
                    const value = &self.floats[self.nf - 1];
                    const result = if (Float == f80)
                        switch (op) {
                            .rsqrt => extended_kernels.rsqrt(value.*),
                            .cbrt => extended_kernels.cbrt(value.*),
                            .exp => extended_kernels.exp(value.*),
                            .exp2 => extended_kernels.exp2(value.*),
                            .log2 => extended_kernels.log2(value.*),
                            else => unreachable,
                        }
                    else if (Float == f128)
                        switch (op) {
                            .cbrt => wide_kernels.cbrt(value.*),
                            .rsqrt => wide_kernels.rsqrt(value.*),
                            .exp => wide_kernels.exp(value.*),
                            .exp2 => wide_kernels.exp2(value.*),
                            .exp10 => wide_kernels.exp10(value.*),
                            .expm1 => wide_kernels.expm1(value.*),
                            .log => wide_kernels.log(value.*),
                            .asin => wide_kernels.asin(value.*),
                            .acos => wide_kernels.acos(value.*),
                            .atan => wide_kernels.atan(value.*),
                            .sin => wide_kernels.sin(value.*),
                            .cos => wide_kernels.cos(value.*),
                            .tan => wide_kernels.tan(value.*),
                            else => unreachable,
                        }
                    else if (Float == u16)
                        (if (self.short_format == .b16) kernels.unaryBinary16(op, value.*) else kernels.unaryBfloat16(op, value.*))
                    else
                        kernels.unary(Float, op, value.*);
                    if (Float == f128 and op == .tan and std.math.isNan(result) and std.math.isFinite(value.*))
                        return .unresolved_rounding;
                    value.* = result;
                },
                .sin32, .cos32, .exp32, .log32 => {
                    if (self.nf == 0) return .underflow;
                    const top = &self.floats[self.nf - 1];
                    const value = self.toNumber(top.*);
                    const result = if (is_wide) @as(Number, kernels.unary(f32, op, @floatCast(value))) else kernels.unary(Number, op, value);
                    top.* = self.fromNumber(result);
                },
                .sincos => {
                    if (is_wide) return .arg_type;
                    if (self.nf == 0) return .underflow;
                    if (self.nf == p.max_stack) return .overflow;
                    const cosine = &self.floats[self.nf - 1];
                    const sine = &self.floats[self.nf];
                    if (Float == u16)
                        kernels.pairedShort(self.short_format, cosine.*, sine, cosine)
                    else
                        kernels.paired(Float, cosine.*, sine, cosine);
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
                    const value = self.popInt();
                    return self.pushFloat(if (Float == u16)
                        short_float.fromInt(self.short_format, value)
                    else if (c_rounding and Float == f32)
                        directed.integerToSingle(value)
                    else
                        @floatFromInt(value));
                },
                .to_int, .to_int_floor, .to_int_ceil, .to_int_nearest_even => {
                    if (self.nf == 0) return .underflow;
                    self.nf -= 1;
                    if (is_wide) {
                        const value = rounding.wideInt(Int, self.floats[self.nf], op) orelse return .conversion;
                        return self.pushInt(value);
                    }
                    const n: f64 = self.toNumber(self.floats[self.nf]);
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
                    const product = matrix.dot(av, bv);
                    return self.pushFloat(self.fromNumber(if (c_rounding and Float == f32)
                        directed.cm_fptrunc_f32_f64(product)
                    else
                        @floatCast(product)));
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
                    return self.pushFloat(self.fromNumber(-@as(Number, kernels.log32(u))));
                },
                else => {},
            }
            const first = self.uniform(x);
            const result = switch (op) {
                .prng, .csprng => first,
                .prng_triangular, .csprng_triangular => (first + self.uniform(self.next(secure))) * 0.5,
                .prng_beta22, .csprng_beta22 => blk: {
                    const y = self.uniform(self.next(secure));
                    const z = self.uniform(self.next(secure));
                    break :blk @max(@min(first, y), @min(@max(first, y), z));
                },
                .prng_normal12, .csprng_normal12 => blk: {
                    var sum = first;
                    for (1..12) |_| sum += self.uniform(self.next(secure));
                    break :blk sum - 6;
                },
                else => unreachable,
            };
            return self.pushFloat(self.fromNumber(result));
        }

        fn uniform(self: *const Self, x: u64) Number {
            if (is_wide) return @as(Number, @floatFromInt(x)) * 0x1p-64;
            if (Float == u16) return switch (self.short_format) {
                .b16 => @as(f64, @floatFromInt(x >> 53)) * 0x1p-11,
                .bf16 => @as(f64, @floatFromInt(x >> 56)) * 0x1p-8,
            };
            return if (Float == f64) random.uniform(x) else @as(f32, @floatFromInt(x >> 40)) * 0x1p-24;
        }
    };
}
