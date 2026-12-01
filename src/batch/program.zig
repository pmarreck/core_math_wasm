const std = @import("std");
const builtin = @import("builtin");

pub const packing = @import("options").packing;
pub const pack_expressions = packing != .none and builtin.cpu.arch == .wasm32 and
    std.Target.wasm.featureSetHas(builtin.cpu.features, .simd128);

pub const max_source = 64 * 1024;
pub const max_instructions = 4096;
pub const max_params = 64;
pub const max_stack = 256;
pub const max_depth = 16;
pub const max_repeats = 65536;
pub const max_work = 1_000_000;
pub const max_data = 8192;
pub const max_output = 4096;
pub const max_results = max_repeats;

pub const Kind = enum(u8) { int = 1, float = 2 };
pub const Value = union(Kind) { int: i64, float: f64 };

pub const Status = enum(u32) {
    ok,
    input_limit,
    syntax,
    nesting,
    instruction_limit,
    storage_full,
    invalid_handle,
    arity,
    arg_type,
    not_bound,
    underflow,
    overflow,
    divide_zero,
    conversion,
    loop_limit,
    work_limit,
    final_shape,
    matrix_bounds,
    missing_seed,
    invalid_template,
    result_limit,
};

// These ordinals are used by template.zig. Bump its version if they change.
pub const Word = enum(u8) {
    add,
    sub,
    mul,
    div,
    dup,
    swap,
    drop,
    fadd,
    fsub,
    fmul,
    fdiv,
    fdup,
    fswap,
    fdrop,
    to_float,
    to_int,
    sin32,
    cos32,
    exp32,
    log32,
    dot,
    matmul,
    prng_bits,
    csprng_bits,
    prng,
    csprng,
    prng_normal12,
    csprng_normal12,
    prng_triangular,
    csprng_triangular,
    prng_beta22,
    csprng_beta22,
    prng_exp,
    csprng_exp,
    div_floor,
    div_ceil,
    div_nearest_even,
    to_int_floor,
    to_int_ceil,
    to_int_nearest_even,
    @".",
    @"f.",
};

const IntegerRounding = enum {
    toward_zero,
    floor,
    ceil,
    nearest_even,

    fn resolve(self: IntegerRounding, word: Word) Word {
        return switch (word) {
            .div => switch (self) {
                .toward_zero => .div,
                .floor => .div_floor,
                .ceil => .div_ceil,
                .nearest_even => .div_nearest_even,
            },
            .to_int => switch (self) {
                .toward_zero => .to_int,
                .floor => .to_int_floor,
                .ceil => .to_int_ceil,
                .nearest_even => .to_int_nearest_even,
            },
            else => word,
        };
    }
};

pub const Instruction = union(enum) {
    word: Word,
    int: i64,
    float: f64,
    param: u8,
    repeat: u16,
    end: u16,
};

pub const Pairing = packed struct(u8) {
    length: u5 = 0,
    peak: u3 = 0,
};

comptime {
    if (@sizeOf(Instruction) > 16) @compileError("compiled instructions must fit in 16 bytes");
}

pub const Program = struct {
    instructions: [max_instructions]Instruction = undefined,
    kinds: [max_params]Kind = undefined,
    count: u16 = 0,
    arity: u8 = 0,
    pairings: if (pack_expressions) [max_instructions]Pairing else void = undefined,
    has_pairings: bool = false,

    pub fn compile(self: *Program, source: []const u8, schema: []const u8) Status {
        self.count = 0;
        self.arity = @intCast(schema.len);
        for (schema, self.kinds[0..schema.len]) |kind, *dest| {
            dest.* = switch (kind) {
                1 => .int,
                2 => .float,
                else => return .arg_type,
            };
        }
        var tokens = std.mem.tokenizeAny(u8, source, " \t\r\n");
        const first = tokens.peek() orelse return .syntax;
        const rounding: IntegerRounding = if (std.mem.eql(u8, first, "integer_rounding")) blk: {
            _ = tokens.next();
            const mode = tokens.next() orelse return .syntax;
            break :blk std.meta.stringToEnum(IntegerRounding, mode) orelse return .syntax;
        } else .toward_zero;
        var blocks: [max_depth]u16 = undefined;
        var depth: usize = 0;
        while (tokens.next()) |token| {
            if (self.count == max_instructions) return .instruction_limit;
            const instruction: Instruction = if (std.mem.eql(u8, token, "repeat")) blk: {
                if (depth == blocks.len) return .nesting;
                blocks[depth] = self.count;
                depth += 1;
                break :blk .{ .repeat = undefined };
            } else if (std.mem.eql(u8, token, "end")) blk: {
                if (depth == 0) return .syntax;
                depth -= 1;
                const start = blocks[depth];
                self.instructions[start] = .{ .repeat = self.count + 1 };
                break :blk .{ .end = start + 1 };
            } else if (token[0] == '$') blk: {
                const index = decimal(u8, token[1..]) orelse return .syntax;
                if (index >= self.arity) return .arity;
                break :blk .{ .param = index };
            } else if (std.meta.stringToEnum(Word, token)) |word| .{ .word = rounding.resolve(word) } else blk: {
                if (token.len > 64) return .syntax;
                var digits = token;
                if (digits[0] == '-' or digits[0] == '+') digits = digits[1..];
                if (decimal(u64, digits) != null) {
                    const n = std.fmt.parseInt(i64, token, 10) catch return .syntax;
                    break :blk .{ .int = n };
                }
                if (!decimalFloat(token)) return .syntax;
                const f = std.fmt.parseFloat(f64, token) catch return .syntax;
                if (!std.math.isFinite(f)) return .syntax;
                break :blk .{ .float = f };
            };
            self.instructions[self.count] = instruction;
            self.count += 1;
        }
        return if (depth != 0 or self.count == 0) .syntax else .ok;
    }
};

fn decimal(comptime T: type, digits: []const u8) ?T {
    if (digits.len == 0) return null;
    for (digits) |ch| if (ch < '0' or ch > '9') return null;
    return std.fmt.parseInt(T, digits, 10) catch null;
}

fn decimalFloat(token: []const u8) bool {
    // parseFloat checks the grammar. Exclude hex, separators, and special values.
    var has_marker = false;
    for (token) |ch| switch (ch) {
        '0'...'9', '+', '-' => {},
        '.', 'e', 'E' => has_marker = true,
        else => return false,
    };
    return has_marker;
}
