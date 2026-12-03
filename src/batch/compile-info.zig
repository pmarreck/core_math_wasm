pub const SyntaxKind = enum(u32) { token = 1, textmode = 2, expected_else = 3 };

pub const Reference = extern struct {
    start: u32 = 0,
    length: u32 = 0,
    kind: u32 = 0,

    pub fn fromToken(source: []const u8, token: []const u8, kind: u32) Reference {
        return .{
            .start = @intCast(@intFromPtr(token.ptr) - @intFromPtr(source.ptr)),
            .length = @intCast(token.len),
            .kind = kind,
        };
    }
};

pub const Info = extern struct {
    types: u32 = 0,
    first: Reference = .{},
    second: Reference = .{},

    pub fn syntax(self: *Info, source: []const u8, kind: SyntaxKind, token: ?[]const u8, context: ?[]const u8) void {
        self.first = if (token) |value| Reference.fromToken(source, value, @backingInt(kind)) else .{ .kind = @backingInt(kind) };
        self.second = if (context) |value| Reference.fromToken(source, value, 0) else .{};
    }
};
