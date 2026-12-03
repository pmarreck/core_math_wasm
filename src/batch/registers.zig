const std = @import("std");

pub const bank_size = 8;
pub const slot_count = 3 * bank_size;
pub const max_lanes = 4096;
pub const Mask = u24;
pub const Banks = u3;
pub const all_banks: Banks = std.math.maxInt(Banks);

pub const Bank = enum(u2) {
    f32,
    f64,
    i64,

    pub fn width(self: Bank) u8 {
        return if (self == .f32) 4 else 8;
    }

    pub fn bit(self: Bank) Banks {
        return @as(Banks, 1) << @backingInt(self);
    }
};

pub fn pages(stride: usize, banks: Banks) usize {
    var bytes: usize = 0;
    for (std.enums.values(Bank)) |bank| {
        if (banks & bank.bit() != 0) bytes += bank_size * @as(usize, bank.width()) * stride;
    }
    return (bytes + 65535) / 65536;
}

pub const Access = packed struct(u6) {
    slot: u5,
    write: bool,

    pub fn parse(token: []const u8) ?Access {
        if (token.len != 6 or (token[0] != 'r' and token[0] != 'w') or
            token[4] != '_' or token[5] < '0' or token[5] > '7') return null;
        const kind = std.meta.stringToEnum(Bank, token[1..4]) orelse return null;
        return .{
            .slot = @as(u5, @backingInt(kind)) * bank_size + @as(u5, @intCast(token[5] - '0')),
            .write = token[0] == 'w',
        };
    }

    pub fn decode(bits: u64) ?Access {
        const access: Access = @bitCast(std.math.cast(u6, bits) orelse return null);
        return if (access.slot < slot_count) access else null;
    }

    pub fn bank(self: Access) Bank {
        return @fromBackingInt(@as(u2, @intCast(self.slot / bank_size)));
    }

    pub fn bit(self: Access) Mask {
        return @as(Mask, 1) << self.slot;
    }

    // Selected banks pack in f32, f64, i64 order. The lanes of a slot are contiguous.
    pub fn offset(self: Access, stride: usize, banks: Banks) usize {
        var bank_base: usize = 0;
        for (std.enums.values(Bank)) |kind| {
            if (kind == self.bank()) break;
            if (banks & kind.bit() != 0) bank_base += bank_size * @as(usize, kind.width());
        }
        return (bank_base + @as(usize, self.slot % bank_size) * self.bank().width()) * stride;
    }
};
