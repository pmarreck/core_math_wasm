pub const max_depth = 16;
pub const Error = error{ Syntax, Nesting, ExpectedElse };

// Appended to the existing template wire format. Keep these ordinals stable.
pub const Word = enum(u8) {
    times,
    end,
    @"if",
    @"else",
    then,
    begin,
    until,
    @"while",
    repeat,
    do,
    loop,
    @"+loop",
    i,
    dump,
};

pub const Operation = struct {
    word: Word,
    target: u16 = 0,
};

const Block = struct {
    kind: Word,
    start: u16,
    middle: u16 = 0,
};

pub const Linker = struct {
    blocks: [max_depth]Block = undefined,
    depth: usize = 0,

    pub fn sourceWord(self: *const Linker, word: Word, scope: usize) Word {
        if (word == .repeat and (self.depth == scope or self.blocks[self.depth - 1].kind != .@"while")) return .times;
        return word;
    }

    fn current(self: *Linker) error{Syntax}!*Block {
        if (self.depth == 0) return error.Syntax;
        return &self.blocks[self.depth - 1];
    }

    // A null output validates definition structure before it is expanded.
    pub fn link(self: *Linker, output: anytype, at: u16, word: Word) Error!Operation {
        var result: Operation = .{ .word = word };
        switch (word) {
            .times, .@"if", .begin, .do => {
                if (self.depth == self.blocks.len) return error.Nesting;
                self.blocks[self.depth] = .{ .kind = word, .start = at };
                self.depth += 1;
            },
            .@"else", .@"while" => {
                const block = try self.current();
                const opener: Word = if (word == .@"else") .@"if" else .begin;
                if (block.kind != opener) return error.Syntax;
                if (word == .@"else") patch(output, block.start, at + 1);
                block.kind = word;
                block.middle = at;
            },
            .end, .then, .until, .repeat, .loop, .@"+loop" => {
                const block = (try self.current()).*;
                if (word == .then and block.kind == .@"if") return error.ExpectedElse;
                const opener: Word = switch (word) {
                    .end => .times,
                    .then => .@"else",
                    .until => .begin,
                    .repeat => .@"while",
                    .loop, .@"+loop" => .do,
                    else => unreachable,
                };
                if (block.kind != opener) return error.Syntax;
                switch (word) {
                    .end, .loop, .@"+loop" => patch(output, block.start, at + 1),
                    .then, .repeat => patch(output, block.middle, at + 1),
                    else => {},
                }
                if (word != .then) result.target = block.start + 1;
                self.depth -= 1;
            },
            .i => {
                if (comptime @TypeOf(output) == @TypeOf(null)) return result;
                var skip: u16 = 0;
                var depth = self.depth;
                while (depth != 0) {
                    depth -= 1;
                    switch (self.blocks[depth].kind) {
                        .do => {
                            result.target = skip;
                            return result;
                        },
                        .times, .begin, .@"while" => skip += 1,
                        else => {},
                    }
                }
                return error.Syntax;
            },
            .dump => {},
        }
        return result;
    }
};

fn patch(output: anytype, at: u16, target: u16) void {
    if (comptime @TypeOf(output) != @TypeOf(null)) output[at].control.target = target;
}
