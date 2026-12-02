const std = @import("std");
const stacks = @import("stack-types.zig");
const text = @import("source.zig");
const tokens = @import("tokens.zig");
const text_stack = @import("text-stack.zig");
const CompileInfo = @import("compile-info.zig").Info;
const Word = @import("program.zig").Word;

pub const IntegerRounding = enum {
    toward_zero,
    floor,
    ceil,
    nearest_even,

    pub fn resolve(self: IntegerRounding, word: Word) Word {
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
            .@"*/", .@"*/mod" => @fromBackingInt(@intCast(@backingInt(word) + @as(u8, @backingInt(self)))),
            else => word,
        };
    }
};

const rounding_word = "integer_rounding";
const c_rounding_word = "c_rounding";
const atan2_failure_word = "atan2_failure";
pub const Atan2Failure = enum { @"error", nan };

const Configuration = struct {
    selection: stacks.Selection = .{},
    rounding: IntegerRounding = .toward_zero,
    atan2_failure: Atan2Failure = .@"error",
    c_rounding: ?stacks.CRounding = null,
    text_mode: text_stack.Mode = .utf8,
    auto_bom: bool = false,
    limits: ?[2]u16 = null,
};

pub fn read(lexer: *text.Lexer, info: *CompileInfo) error{Syntax}!Configuration {
    var selection: ?stacks.Selection = null;
    var rounding: ?IntegerRounding = null;
    var atan2_failure: ?Atan2Failure = null;
    var c_rounding: ?stacks.CRounding = null;
    var text_mode: ?text_stack.Mode = null;
    var auto_bom = false;
    var limits: ?[2]u16 = null;
    for (0..7) |_| {
        if (try stacks.read(lexer)) |configured| {
            if (selection != null) return error.Syntax;
            selection = configured;
        } else if (try readCRounding(lexer)) |mode| {
            if (c_rounding != null) return error.Syntax;
            c_rounding = mode;
        } else if (try readRounding(lexer)) |mode| {
            if (rounding != null) return error.Syntax;
            rounding = mode;
        } else if (try readAtan2Failure(lexer)) |mode| {
            if (atan2_failure != null) return error.Syntax;
            atan2_failure = mode;
        } else if (try readTextMode(lexer, info)) |mode| {
            if (text_mode != null) return error.Syntax;
            text_mode = mode;
        } else if (try readLimits(lexer)) |configured| {
            if (limits != null) return error.Syntax;
            limits = configured;
        } else {
            var lookahead = lexer.*;
            const first = try lookahead.next() orelse break;
            if (!tokens.matches(first, "auto_bom")) break;
            if (auto_bom) return error.Syntax;
            auto_bom = true;
            lexer.* = lookahead;
        }
    }
    return .{
        .selection = selection orelse .{},
        .rounding = rounding orelse .toward_zero,
        .atan2_failure = atan2_failure orelse .@"error",
        .c_rounding = c_rounding,
        .text_mode = text_mode orelse .utf8,
        .auto_bom = auto_bom,
        .limits = limits,
    };
}

fn readCRounding(lexer: *text.Lexer) error{Syntax}!?stacks.CRounding {
    var lookahead = lexer.*;
    const first = try lookahead.next() orelse return null;
    const mode = tokens.named(stacks.CRounding, first) orelse return null;
    const next = try lookahead.next() orelse return null;
    if (!tokens.matches(next, c_rounding_word)) return null;
    lexer.* = lookahead;
    return mode;
}

fn readAtan2Failure(lexer: *text.Lexer) error{Syntax}!?Atan2Failure {
    var lookahead = lexer.*;
    const first = try lookahead.next() orelse return null;
    if (std.mem.eql(u8, first, "Nan")) return null;
    const mode: Atan2Failure = if (std.mem.eql(u8, first, "NaN")) .nan else tokens.named(Atan2Failure, first) orelse return null;
    const next = try lookahead.next() orelse return null;
    if (!tokens.matches(next, atan2_failure_word)) return null;
    lexer.* = lookahead;
    return mode;
}

fn readRounding(lexer: *text.Lexer) error{Syntax}!?IntegerRounding {
    var lookahead = lexer.*;
    const first = try lookahead.next() orelse return null;
    const mode = if (tokens.matches(first, rounding_word)) blk: {
        // Keep the original prefix spelling accepted by older source programs.
        const mode = try lookahead.next() orelse return error.Syntax;
        break :blk tokens.named(IntegerRounding, mode) orelse return error.Syntax;
    } else blk: {
        const mode = tokens.named(IntegerRounding, first) orelse return null;
        const next = try lookahead.next() orelse return error.Syntax;
        if (!tokens.matches(next, rounding_word)) return error.Syntax;
        break :blk mode;
    };
    lexer.* = lookahead;
    return mode;
}

fn readTextMode(lexer: *text.Lexer, info: *CompileInfo) error{Syntax}!?text_stack.Mode {
    var lookahead = lexer.*;
    const first = try lookahead.next() orelse return null;
    const mode = tokens.named(text_stack.Mode, first) orelse return null;
    const next = try lookahead.next();
    if (next) |directive| {
        if (tokens.matches(directive, "textmode")) {
            lexer.* = lookahead;
            return mode;
        }
    }
    info.syntax(lexer.input, .textmode, next, first);
    return error.Syntax;
}

fn readLimits(lexer: *text.Lexer) error{Syntax}!?[2]u16 {
    var probe = lexer.*;
    const first = try probe.next() orelse return null;
    if (!std.ascii.isDigit(first[0])) return null;
    const second = try probe.next() orelse return null;
    if (!std.ascii.isDigit(second[0])) return null;
    const word = try probe.next() orelse return null;
    if (!tokens.matches(word, "output_limits")) return null;
    const stdout = std.fmt.parseInt(u16, first, 10) catch return error.Syntax;
    const stderr = std.fmt.parseInt(u16, second, 10) catch return error.Syntax;
    if (stdout > text_stack.capacity or stderr > text_stack.capacity) return error.Syntax;
    lexer.* = probe;
    return .{ stdout, stderr };
}

pub fn reserved(name: []const u8) bool {
    return tokens.named(IntegerRounding, name) != null or
        tokens.named(text_stack.Mode, name) != null or
        tokens.matches(name, rounding_word) or tokens.matches(name, c_rounding_word) or
        tokens.matches(name, atan2_failure_word) or tokens.matches(name, "textmode") or
        tokens.matches(name, "auto_bom") or tokens.matches(name, "output_limits");
}
