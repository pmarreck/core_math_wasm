const std = @import("std");
const tokens = @import("tokens.zig");
const builtin = @import("builtin");
const text = @import("source.zig");
const flow = @import("flow.zig");
const stacks = @import("stack-types.zig");
const literals = @import("literals.zig");
const qualified = @import("qualified.zig");
const prelude = @import("prelude.zig");
const text_literal = @import("text-literal.zig");
const CompileInfo = @import("compile-info.zig").Info;
const text_stack = @import("text-stack.zig");

pub const packing = @import("options").packing;
pub const pack_expressions = packing != .none and builtin.cpu.arch == .wasm32 and
    std.Target.wasm.featureSetHas(builtin.cpu.features, .simd128);

pub const max_source = text.max_bytes;
pub const max_instructions = 4096;
pub const max_params = 64;
pub const max_stack = 256;
pub const max_depth = flow.max_depth;
pub const max_repeats = 65536;
pub const max_work = 1_000_000;
pub const max_data = 8192;
pub const max_output = 4096;
pub const max_results = max_repeats;

pub const Kind = stacks.Kind;
pub const Value = stacks.Value;
pub const StackTypes = stacks.Types;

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
    boolean,
    shift_range,
    exponent_range,
    expectation_failed,
    unresolved_rounding,
    unsupported_rounding,
    unsupported_kernel,
    type_conflict,
    invalid_string,
    string_limit,
    echo_length,
    echo_byte,
    echo_limit,
    text_mode,
    format_syntax,
    format_limit,
    not_lowerable,
    result_shape,
    unsupported_stack_type,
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
    @"<",
    @">",
    @"<>",
    @"=",
    @"and",
    band,
    @"or",
    bor,
    not,
    bnot,
    @"0<>",
    xor,
    bxor,
    @"2*",
    @"2/",
    @"<<",
    @">>",
    @"**",
    select,
    fselect,
    atan2,
    expect,
    sin,
    cos,
    sincos,
    acos,
    asin,
    atan,
    atan2_nan,
    @"*/",
    mul_div_floor,
    mul_div_ceil,
    mul_div_nearest_even,
    @"*/mod",
    mul_div_mod_floor,
    mul_div_mod_ceil,
    mul_div_mod_nearest_even,
    tan,
    cbrt,
    rsqrt,
    hypot,
    exp,
    exp2,
    expm1,
    log,
    log2,
    log10,
    log1p,
    pow,
    sqrt,
    acosh,
    asinh,
    atanh,
    cosh,
    sinh,
    tanh,
    erf,
    erfc,
    exp10,
    exp2m1,
    exp10m1,
    log2p1,
    log10p1,
    sinpi,
    cospi,
    tanpi,
    asinpi,
    acospi,
    atanpi,
    lgamma,
    tgamma,
    atan2pi,
    atan2pi_nan,
    compound,
    echo,
    fd1,
    fd2,
    bom,
    printf,
    wprintf,

    pub fn scaledOptions(self: Word) struct { mode: Word, remainder: bool } {
        const slot = @backingInt(self) - @backingInt(Word.@"*/");
        const modes = [_]Word{ .div, .div_floor, .div_ceil, .div_nearest_even };
        return .{ .mode = modes[slot % modes.len], .remainder = slot >= modes.len };
    }
};

pub const Instruction = union(enum) {
    word: Word,
    int: i64,
    float: f64,
    short: u16,
    param: u8,
    control: flow.Operation,
    wide: u64,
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
    literal_high: [max_instructions]u64 = undefined,
    kinds: [max_params]Kind = undefined,
    count: u16 = 0,
    arity: u8 = 0,
    pairings: if (pack_expressions) [max_instructions]Pairing else void = undefined,
    has_pairings: bool = false,
    types: StackTypes = .{},
    limits: [2]u16 = text_stack.default_limits,

    pub fn compile(self: *Program, source: []const u8, schema: []const u8, info: *CompileInfo) Status {
        self.count = 0;
        self.arity = @intCast(schema.len);
        const bom_len: usize = if (std.mem.startsWith(u8, source, "\xef\xbb\xbf")) 3 else 0;
        var lexer: text.Lexer = .{ .input = source, .cursor = bom_len };
        const config = prelude.read(&lexer, info) catch return .syntax;
        const body = source[lexer.cursor..];
        self.types = config.selection.types;
        self.types.text_mode = config.text_mode;
        self.types.custom_limits = config.limits != null;
        self.limits = config.limits orelse text_stack.default_limits;
        const selection = if (std.mem.indexOf(u8, body, "cr_") != null)
            qualified.select(lexer, if (config.selection.explicit_float) self.types.precision else null, info) catch |err| return switch (err) {
                error.Syntax => .syntax,
                error.TypeConflict => .type_conflict,
            }
        else
            qualified.Selection{};
        if (selection.precision) |inferred| self.types.precision = inferred;
        if (!self.types.supported()) return .unsupported_stack_type;
        if (config.c_rounding) |mode| {
            if (self.types.precision != .f32) return .arg_type;
            if (!@import("options").c_rounding and mode != .nearest_even) return .unsupported_rounding;
            self.types.c_rounding = mode;
        }
        for (schema, self.kinds[0..schema.len]) |kind, *dest| {
            dest.* = switch (kind) {
                254 => self.types.intKind(),
                255 => self.types.floatKind(),
                else => std.enums.fromInt(Kind, kind) orelse return .arg_type,
            };
            if (!self.types.allows(dest.*)) return .arg_type;
        }
        var compiler: Compiler = .{
            .program = self,
            .input = source,
            .info = info,
            .rounding = config.rounding,
            .atan2_failure = config.atan2_failure,
            .auto_bom = config.auto_bom,
            .dictionary = selection.dictionary,
        };
        const plain = compiler.compilePlain(body);
        if (plain == .ok) return .ok;
        // Keep simple lowercase programs on the tokenizer path. Retry for
        // aliases, comments, strings or definitions only when source can use them.
        if (std.mem.indexOfAny(u8, body, "\"():;ABCDEFGHIJKLMNOPQRSTUVWXYZ") == null) return plain;
        info.first = .{};
        return compiler.compileExtended(&lexer);
    }
};

// Each non-alias frame adds at least one instruction to the flattened body.
var expansion_stack: [max_instructions]text.Range = undefined;
var expansion_scopes: [max_instructions]u8 = undefined;

const Compiler = struct {
    program: *Program,
    input: []const u8,
    info: *CompileInfo,
    rounding: prelude.IntegerRounding,
    atan2_failure: prelude.Atan2Failure,
    auto_bom: bool,
    dictionary: text.Dictionary = .{},
    linker: flow.Linker = .{},

    inline fn compilePlain(self: *Compiler, input: []const u8) Status {
        var words = std.mem.tokenizeAny(u8, input, " \t\r\n");
        while (words.next()) |token| {
            const status = @call(.always_inline, append, .{ self, token, 0, false });
            if (status != .ok) return status;
        }
        return self.finish();
    }

    noinline fn compileExtended(self: *Compiler, lexer: *text.Lexer) Status {
        self.program.count = 0;
        self.linker.depth = 0;
        while (lexer.next() catch return .syntax) |token| {
            const status = if (std.mem.eql(u8, token, ":")) self.define(lexer) else self.emit(token);
            if (status != .ok) return status;
        }
        return self.finish();
    }

    fn finish(self: *const Compiler) Status {
        return if (self.linker.depth != 0 or self.program.count == 0) .syntax else .ok;
    }

    fn define(self: *Compiler, lexer: *text.Lexer) Status {
        if (self.linker.depth != 0) return .syntax;
        if (self.dictionary.entries.len == 0) self.dictionary = text.Dictionary.index(lexer.*) catch return .syntax;
        const name = (lexer.next() catch return .syntax) orelse return .syntax;
        if (wordFor(name, true) != null or flowWord(name, true) != null or booleanLiteral(name, true) != null or
            prelude.reserved(name) or stacks.reserved(name) or literals.constantName(name, true) != null or literals.isNan(name, true) or
            qualified.lookup(name) != null) return .syntax;
        const definition = self.dictionary.find(self.input, name) orelse return .syntax;
        var body = text.Lexer.within(self.input, definition.body);
        lexer.cursor = @as(usize, definition.body.end) + 1;
        var size: u16 = 0;
        var structure: flow.Linker = .{};
        var single: ?text.Range = null;
        var high: u64 = undefined;
        var string_cells: [max_stack - 1]u32 = undefined;
        var local_types = self.program.types;
        if (definition.kernels.first != 0) local_types.precision = qualified.precisionAt(self.input, definition.kernels.first);
        while (body.next() catch return .syntax) |token| {
            if (self.dictionary.find(self.input, token)) |entry| {
                if (entry.instructions == text.Definition.pending) return .syntax;
                if (entry.instructions == 0) continue;
                single = if (size == 0) entry.body else null;
                size = @min(max_instructions + 1, size + entry.instructions);
                continue;
            }
            single = if (size == 0) .{ .start = @intCast(body.cursor - token.len), .end = @intCast(body.cursor) } else null;
            const added: u16 = if (token[0] == '"') blk: {
                const string = text_literal.encode(self.program.types.text_mode, self.auto_bom, token, &string_cells) catch |err| return text_literal.status(err);
                break :blk @intCast(string.cells.len + 1);
            } else blk: {
                _ = self.decodeValue(token, local_types, &high, true) catch |err| {
                    if (err == error.Arity) return .arity;
                    const word = flowWord(token, true) orelse return self.unrecognized(token);
                    _ = structure.link(null, 0, structure.sourceWord(word, 0)) catch |problem| return compileStatus(problem);
                };
                break :blk 1;
            };
            size = @min(max_instructions + 1, size + added);
        }
        if (structure.depth != 0) return .syntax;
        if (single) |range| definition.body = range;
        definition.instructions = size;
        return .ok;
    }

    fn emit(self: *Compiler, token: []const u8) Status {
        if (self.dictionary.find(self.input, token)) |definition| {
            if (definition.instructions == text.Definition.pending) return .syntax;
            if (definition.instructions == 0) return .ok;
            if (definition.instructions > max_instructions - self.program.count) return .instruction_limit;
            return self.expand(definition.body);
        }
        return self.append(token, 0, true);
    }

    fn expand(self: *Compiler, initial: text.Range) Status {
        var lexer = text.Lexer.within(self.input, initial);
        var saved: usize = 0;
        var scope = self.linker.depth;
        while (true) {
            if (lexer.next() catch return .syntax) |token| {
                if (self.dictionary.find(self.input, token)) |definition| {
                    if (definition.instructions == 0) continue;
                    if (saved == expansion_stack.len) return .instruction_limit;
                    expansion_stack[saved] = .{ .start = @intCast(lexer.cursor), .end = @intCast(lexer.input.len) };
                    expansion_scopes[saved] = @intCast(scope);
                    saved += 1;
                    lexer = text.Lexer.within(self.input, definition.body);
                    scope = self.linker.depth;
                } else {
                    const status = self.append(token, scope, true);
                    if (status != .ok) return status;
                }
            } else {
                if (saved == 0) return .ok;
                saved -= 1;
                lexer = text.Lexer.within(self.input, expansion_stack[saved]);
                scope = expansion_scopes[saved];
            }
        }
    }

    fn append(self: *Compiler, token: []const u8, scope: usize, comptime allow_aliases: bool) Status {
        if (allow_aliases and token[0] == '"') return text_literal.append(self.program, self.auto_bom, token);
        const count = self.program.count;
        if (count == max_instructions) return .instruction_limit;
        var instruction = self.decodeValue(token, self.program.types, &self.program.literal_high[count], allow_aliases) catch |err| blk: {
            if (err == error.Arity) return .arity;
            const word = flowWord(token, allow_aliases) orelse return self.unrecognized(token);
            const operation = self.linker.link(&self.program.instructions, count, self.linker.sourceWord(word, scope)) catch |problem| return compileStatus(problem);
            break :blk Instruction{ .control = operation };
        };
        if (instruction == .word) instruction.word = optimizeBoolean(instruction.word, self.program.instructions[0..count], self.program.types.trueValue());
        self.program.instructions[count] = instruction;
        self.program.count += 1;
        return .ok;
    }

    noinline fn unrecognized(self: *const Compiler, token: []const u8) Status {
        self.info.syntax(self.input, .token, token, null);
        return .syntax;
    }

    inline fn decodeValue(self: *const Compiler, token: []const u8, types: StackTypes, high: *u64, comptime allow_aliases: bool) error{ Syntax, Arity }!Instruction {
        if (token[0] == '$') {
            const index = literals.decimal(u8, token[1..]) orelse return error.Syntax;
            if (index >= self.program.arity) return error.Arity;
            return .{ .param = index };
        }
        if (wordFor(token, allow_aliases) orelse qualifiedWord(token)) |word| {
            if (self.atan2_failure == .nan) switch (word) {
                .atan2 => return .{ .word = .atan2_nan },
                .atan2pi => return .{ .word = .atan2pi_nan },
                else => {},
            };
            return .{ .word = self.rounding.resolve(word) };
        }
        if (booleanLiteral(token, allow_aliases)) |value| return .{ .int = if (value == 0) 0 else types.trueValue() };
        return literals.parse(token, types, high, allow_aliases);
    }
};

fn qualifiedWord(token: []const u8) ?Word {
    const kernel = qualified.lookup(token) orelse return null;
    return std.meta.stringToEnum(Word, kernel.base);
}

fn compileStatus(err: error{ Syntax, Nesting }) Status {
    return switch (err) {
        error.Syntax => .syntax,
        error.Nesting => .nesting,
    };
}

fn flowWord(token: []const u8, comptime allow_aliases: bool) ?flow.Word {
    if (token.len == 2) {
        if (std.mem.eql(u8, token, "??")) return .@"if";
        if (std.mem.eql(u8, token, "::")) return .@"else";
        if (std.mem.eql(u8, token, ";;")) return .then;
    }
    return if (allow_aliases) tokens.named(flow.Word, token) else std.meta.stringToEnum(flow.Word, token);
}

fn booleanLiteral(token: []const u8, comptime allow_aliases: bool) ?i64 {
    if (std.mem.eql(u8, token, "true") or (allow_aliases and tokens.matches(token, "true"))) return -1;
    if (std.mem.eql(u8, token, "false") or (allow_aliases and tokens.matches(token, "false"))) return 0;
    return null;
}

fn optimizeBoolean(word: Word, previous: []const Instruction, true_value: i64) Word {
    const size = previous.len;
    switch (word) {
        .not => if (size >= 1 and canonical(previous[size - 1], true_value)) return .bnot,
        .@"and", .@"or", .xor => if (size >= 2) {
            const first = previous[size - 2];
            const second = previous[size - 1];
            // A comparison or a checked logical operation leaves a canonical
            // flag after a successful run. The next dup supplies it twice.
            const duplicated = second == .word and second.word == .dup and canonical(first, true_value);
            const constants = first == .int and canonical(first, true_value) and second == .int and canonical(second, true_value);
            if (duplicated or constants) return switch (word) {
                .@"and" => .band,
                .@"or" => .bor,
                .xor => .bxor,
                else => unreachable,
            };
        },
        else => {},
    }
    return word;
}

fn canonical(instruction: Instruction, true_value: i64) bool {
    return switch (instruction) {
        .int => |value| value == 0 or value == true_value,
        .word => |word| switch (word) {
            .@"<", .@">", .@"<>", .@"=", .@"0<>", .@"and", .@"or", .xor, .not => true,
            else => false,
        },
        else => false,
    };
}

inline fn wordFor(token: []const u8, comptime allow_aliases: bool) ?Word {
    const built_in = if (allow_aliases) tokens.named(Word, token) else std.meta.stringToEnum(Word, token);
    if (built_in) |word| return switch (word) {
        .atan2_nan, .atan2pi_nan, .mul_div_floor, .mul_div_ceil, .mul_div_nearest_even, .mul_div_mod_floor, .mul_div_mod_ceil, .mul_div_mod_nearest_even => null,
        else => word,
    };
    if (token.len == 1) return switch (token[0]) {
        '+' => .add,
        '-' => .sub,
        '*' => .mul,
        '/' => .div,
        '&' => .band,
        '|' => .bor,
        '!' => .bnot,
        '^' => .bxor,
        else => null,
    };
    const aliases = comptime blk: {
        @setEvalBranchQuota(4000);
        break :blk std.StaticStringMap(Word).initComptime(.{
            .{ "!=", .@"<>" }, .{ "&&", .@"and" }, .{ "||", .@"or" },
            .{ "!!", .not },   .{ "0=", .not },    .{ "0!=", .@"0<>" },
            .{ "^^", .xor },   .{ ">&1", .fd1 },   .{ ">&2", .fd2 },
        });
    };
    return aliases.get(token);
}
