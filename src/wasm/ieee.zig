export fn cm_sqrt32(value: f32) f32 {
    @setFloatMode(.strict);
    return @sqrt(value);
}

export fn cm_sqrt64(value: f64) f64 {
    @setFloatMode(.strict);
    return @sqrt(value);
}
