const std = @import("std");

pub inline fn matches(token: []const u8, comptime name: []const u8) bool {
    return std.mem.eql(u8, token, name) or std.mem.eql(u8, token, comptime uppercase(name)) or
        std.mem.eql(u8, token, comptime capitalized(name, 0));
}

pub inline fn named(comptime Name: type, token: []const u8) ?Name {
    if (std.meta.stringToEnum(Name, token)) |name| return name;
    if (token.len != 0 and std.ascii.isUpper(token[0])) return lookupAlias(Name, token);
    // Words such as +loop can have a symbol before the first letter.
    inline for (comptime std.meta.fieldNames(Name)) |field| {
        if (comptime firstLetter(field)) |index| {
            if (index != 0 and token.len == field.len and std.ascii.isUpper(token[index]) and
                std.mem.eql(u8, token[0..index], field[0..index])) return lookupAlias(Name, token);
        }
    }
    return null;
}

noinline fn lookupAlias(comptime Name: type, token: []const u8) ?Name {
    const aliases = comptime blk: {
        const fields = std.meta.fieldNames(Name);
        @setEvalBranchQuota(256 * fields.len);
        var entries: [fields.len * 2]struct { []const u8, Name } = undefined;
        var count = 0;
        for (fields) |field| {
            const first = firstLetter(field) orelse continue;
            const upper = uppercase(field);
            const value = @field(Name, field);
            entries[count] = .{ upper, value };
            count += 1;
            const initial = capitalized(field, first);
            if (std.mem.eql(u8, upper, initial)) continue;
            entries[count] = .{ initial, value };
            count += 1;
        }
        break :blk std.StaticStringMap(Name).initComptime(entries[0..count]);
    };
    return aliases.get(token);
}

fn firstLetter(comptime text: []const u8) ?usize {
    for (text, 0..) |char, i| {
        if (std.ascii.isLower(char)) return i;
    }
    return null;
}

fn uppercase(comptime text: []const u8) []const u8 {
    comptime var result: [text.len]u8 = undefined;
    inline for (text, 0..) |char, i| result[i] = std.ascii.toUpper(char);
    const immutable = result;
    return &immutable;
}

fn capitalized(comptime text: []const u8, comptime first: usize) []const u8 {
    comptime var result = text[0..text.len].*;
    result[first] = std.ascii.toUpper(result[first]);
    const immutable = result;
    return &immutable;
}
