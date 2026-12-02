const std = @import("std");
const options = @import("options");
const stacks = @import("stack-types.zig");
const text = @import("source.zig");

const Precision = stacks.FloatPrecision;
const Kernel = struct { base: []const u8, precision: Precision };

const catalog = entries: {
    @setEvalBranchQuota(500_000);
    var pairs: [options.all_kernel_symbols.len]struct { []const u8, Kernel } = undefined;
    for (options.all_kernel_symbols, options.all_kernel_precisions, &pairs) |symbol, format, *pair| {
        const Category = enum { binary64, binary32, binary16, binaryb16, binary80, binary128 };
        const precision: Precision, const suffix: []const u8 = switch (std.meta.stringToEnum(Category, format).?) {
            .binary64 => .{ .f64, "" },
            .binary32 => .{ .f32, "f" },
            .binary16 => .{ .b16, "f16" },
            .binaryb16 => .{ .bf16, "_bf16" },
            .binary80 => .{ .b80, "l" },
            .binary128 => .{ .b128, "q" },
        };
        if (!std.mem.startsWith(u8, symbol, "cr_") or !std.mem.endsWith(u8, symbol, suffix)) @compileError("invalid kernel name: " ++ symbol);
        pair.* = .{ symbol, .{ .base = symbol[3 .. symbol.len - suffix.len], .precision = precision } };
    }
    break :entries std.StaticStringMap(Kernel).initComptime(pairs);
};

pub fn lookup(name: []const u8) ?Kernel {
    if (!std.mem.startsWith(u8, name, "cr_")) return null;
    return catalog.get(name);
}

pub const Reference = extern struct {
    start: u32 = 0,
    length: u32 = 0,
    kind: u32 = 0,
};

pub const Info = extern struct {
    types: u32 = 0,
    first: Reference = .{},
    second: Reference = .{},
};

fn tokenAt(source: []const u8, location: u16) []const u8 {
    var lexer: text.Lexer = .{ .input = source, .cursor = @as(usize, location) - 1 };
    return (lexer.next() catch unreachable).?;
}

pub fn precisionAt(source: []const u8, location: u16) Precision {
    return lookup(tokenAt(source, location)).?.precision;
}

fn reference(source: []const u8, location: u16) Reference {
    const token = tokenAt(source, location);
    return .{
        .start = @as(u32, location) - 1,
        .length = @intCast(token.len),
        .kind = kind(lookup(token).?.precision),
    };
}

fn kind(precision: Precision) u32 {
    return @backingInt((stacks.Types{ .precision = precision }).floatKind());
}

fn record(source: []const u8, uses: *text.KernelUses, location: u16) void {
    if (location == 0 or uses.different != 0) return;
    if (uses.first == 0) {
        uses.first = location;
    } else if (precisionAt(source, uses.first) != precisionAt(source, location)) {
        uses.different = location;
    }
}

fn observe(lexer: text.Lexer, token: []const u8, dictionary: text.Dictionary, uses: *text.KernelUses) void {
    if (lookup(token) != null) {
        record(lexer.input, uses, @intCast(lexer.cursor - token.len + 1));
    } else if (dictionary.find(lexer.input, token)) |definition| {
        record(lexer.input, uses, definition.kernels.first);
        record(lexer.input, uses, definition.kernels.different);
    }
}

pub const Selection = struct {
    precision: ?Precision = null,
    dictionary: text.Dictionary = .{},
};

/// Summarize each definition at its declaration without expanding it. Only
/// top-level uses contribute to the program's precision requirements.
pub noinline fn select(body: text.Lexer, explicit: ?Precision, info: *Info) error{ Syntax, TypeConflict }!Selection {
    var lexer = body;
    var selection: Selection = .{};
    var uses: text.KernelUses = .{};
    while (try lexer.next()) |token| {
        if (std.mem.eql(u8, token, ":")) {
            if (selection.dictionary.entries.len == 0) selection.dictionary = try text.Dictionary.index(lexer);
            const name = (try lexer.next()) orelse return error.Syntax;
            const definition = selection.dictionary.find(lexer.input, name) orelse return error.Syntax;
            var contents = text.Lexer.within(lexer.input, definition.body);
            while (try contents.next()) |item| observe(contents, item, selection.dictionary, &definition.kernels);
            lexer.cursor = @as(usize, definition.body.end) + 1;
        } else observe(lexer, token, selection.dictionary, &uses);
    }
    if (uses.first == 0) return selection;
    const first = precisionAt(body.input, uses.first);
    if (uses.different != 0) {
        info.first = reference(body.input, uses.first);
        info.second = reference(body.input, uses.different);
        return error.TypeConflict;
    }
    if (explicit) |chosen| {
        if (chosen != first) {
            info.first = reference(body.input, uses.first);
            info.second.kind = kind(chosen);
            return error.TypeConflict;
        }
    }
    selection.precision = first;
    return selection;
}
