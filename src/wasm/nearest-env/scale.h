#ifndef CORE_MATH_WASM_SCALE_H
#define CORE_MATH_WASM_SCALE_H

#include <stdint.h>

/* Adapted from musl scalbn.c bundled with the pinned Zig. The packaged
   musl copyright applies. Wasm evaluates each operation in binary64. */
static inline double cm_scale_binary64(double value, int exponent) {
  if (exponent > 1023) {
    value *= 0x1p1023;
    exponent -= 1023;
    if (exponent > 1023) {
      value *= 0x1p1023;
      exponent -= 1023;
      if (exponent > 1023) exponent = 1023;
    }
  } else if (exponent < -1022) {
    /* Leave the final exponent below -53 to avoid double rounding. */
    value *= 0x1p-969;
    exponent += 969;
    if (exponent < -1022) {
      value *= 0x1p-969;
      exponent += 969;
      if (exponent < -1022) exponent = -1022;
    }
  }
  const union {uint64_t bits; double value;} scale = {
    .bits = (uint64_t)(1023 + exponent) << 52,
  };
  return value * scale.value;
}

#endif
