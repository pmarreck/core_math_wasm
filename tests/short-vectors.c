/* Exhaustive target-precision MPFR vectors for binary16 and bfloat16. */
#include <math.h>
#include <mpfr.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

static float float32(uint32_t bits) {
  float value;
  memcpy(&value, &bits, sizeof value);
  return value;
}

static uint16_t encode_bfloat(float value) {
  uint32_t bits;
  memcpy(&bits, &value, sizeof bits);
  return (uint16_t)(bits >> 16);
}

static float decode_half(uint16_t bits) {
  const unsigned exponent = (bits >> 10) & 31;
  const unsigned fraction = bits & 1023;
  if (exponent == 31)
    return float32(((uint32_t)(bits & 0x8000) << 16) | 0x7f800000 | (fraction << 13));
  const float value = exponent ? ldexpf(1024 + fraction, (int)exponent - 25) : ldexpf(fraction, -24);
  return bits & 0x8000 ? -value : value;
}

/* MPFR has already rounded the value to a representable encoding. */
static uint16_t encode_half(float value) {
  if (isnan(value)) return 0x7e00;
  const uint16_t sign = signbit(value) ? 0x8000 : 0;
  const float magnitude = fabsf(value);
  if (isinf(magnitude)) return sign | 0x7c00;
  if (magnitude < 0x1p-14f) return sign | (uint16_t)ldexpf(magnitude, 24);
  int exponent;
  const float fraction = frexpf(magnitude, &exponent);
  return sign | (uint16_t)(((exponent + 14) << 10) | ((unsigned)ldexpf(fraction, 11) & 1023));
}

int short_unary_vectors(const char *format, int (*operation)(mpfr_ptr, mpfr_srcptr, mpfr_rnd_t)) {
  const int bfloat = !strcmp(format, "bf16");
  if (!operation || (!bfloat && strcmp(format, "b16"))) return 2;
  /* MPFR's minimum exponent includes the subnormal range. The ternary
     result prevents double rounding when MPFR rounds a subnormal again. */
  if (mpfr_set_emin(bfloat ? -132 : -23) || mpfr_set_emax(bfloat ? 128 : 16)) return 2;
  mpfr_t input, output;
  mpfr_init2(input, 24);
  mpfr_init2(output, bfloat ? 8 : 11);
  for (uint32_t bits = 0; bits < 65536; ++bits) {
    mpfr_set_flt(input, bfloat ? float32(bits << 16) : decode_half(bits), MPFR_RNDN);
    const int inexact = operation(output, input, MPFR_RNDN);
    if (mpfr_number_p(output) && !mpfr_zero_p(output))
      mpfr_subnormalize(output, inexact, MPFR_RNDN);
    const float rounded = mpfr_get_flt(output, MPFR_RNDN);
    const uint16_t result = bfloat ? encode_bfloat(rounded) : encode_half(rounded);
    putchar(result & 255);
    putchar(result >> 8);
  }
  mpfr_clears(input, output, (mpfr_ptr)0);
  return ferror(stdout) ? 2 : 0;
}
