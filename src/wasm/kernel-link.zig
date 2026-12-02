const std = @import("std");
const options = @import("options");

const selected_symbols = symbols: {
    @setEvalBranchQuota(500_000);
    var entries: [options.kernel_symbols.len]struct { []const u8 } = undefined;
    for (options.kernel_symbols, &entries) |symbol, *entry| entry.* = .{symbol};
    break :symbols std.StaticStringMap(void).initComptime(entries);
};

pub fn has(comptime symbol: []const u8) bool {
    return !options.selected_batch or selected_symbols.has(symbol);
}

pub inline fn call(comptime symbol: []const u8, comptime Signature: type, arguments: anytype) @typeInfo(Signature).@"fn".return_type.? {
    // A selected build validates every word before publishing its program.
    const linked = comptime linked: {
        @setEvalBranchQuota(500_000);
        break :linked has(symbol);
    };
    return if (linked)
        @call(.auto, @extern(*const Signature, .{ .name = symbol }), arguments)
    else
        unreachable;
}
