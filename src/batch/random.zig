const std = @import("std");
const Blake3 = std.crypto.hash.Blake3;

pub const Secure = struct {
    hash: Blake3,
    page: [64]u8 = undefined,
    cursor: usize = 64,
    offset: u64 = 0,

    pub fn init(seed: *const [32]u8, stream: u64) Secure {
        // With stream zero, these are the raw bytes from random's v1 DRBG.
        var kdf = Blake3.initKdf("random drbg 2026-08-04 v1", .{});
        defer std.crypto.secureZero(u8, std.mem.asBytes(&kdf));
        kdf.update(seed);
        if (stream != 0) {
            var label: [8]u8 = undefined;
            std.mem.writeInt(u64, &label, stream, .big);
            kdf.update("core-math-wasm substream v1");
            kdf.update(&label);
        }
        var key: [32]u8 = undefined;
        defer std.crypto.secureZero(u8, &key);
        kdf.final(&key);
        return .{ .hash = Blake3.init(.{ .key = key }) };
    }

    pub fn next(self: *Secure) u64 {
        if (self.cursor == self.page.len) {
            self.hash.finalizeSeek(self.offset, &self.page);
            self.offset += self.page.len;
            self.cursor = 0;
        }
        const result = std.mem.readInt(u64, self.page[self.cursor..][0..8], .big);
        self.cursor += 8;
        return result;
    }
};

pub fn fast(seed: u64, stream: u64) std.Random.Xoshiro256 {
    var mixer = std.Random.SplitMix64.init(stream);
    return std.Random.Xoshiro256.init(if (stream == 0) seed else seed ^ mixer.next());
}

pub fn uniform(bits: u64) f64 {
    return @as(f64, @floatFromInt(bits >> 11)) * 0x1p-53;
}
