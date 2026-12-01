/* Target-precision MPFR vectors for binary16 and bfloat16. */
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

static int set_short_range(int bfloat) {
  /* MPFR's minimum exponent includes the subnormal range. The ternary
     result prevents double rounding when MPFR rounds a subnormal again. */
  return mpfr_set_emin(bfloat ? -132 : -23) || mpfr_set_emax(bfloat ? 128 : 16);
}

static void write_short(mpfr_ptr output, int inexact, int bfloat) {
  if (mpfr_number_p(output) && !mpfr_zero_p(output))
    mpfr_subnormalize(output, inexact, MPFR_RNDN);
  const float rounded = mpfr_get_flt(output, MPFR_RNDN);
  const uint16_t result = bfloat ? encode_bfloat(rounded) : encode_half(rounded);
  putchar(result & 255);
  putchar(result >> 8);
}

static float decode_short(uint16_t bits, int bfloat) {
  return bfloat ? float32((uint32_t)bits << 16) : decode_half(bits);
}

static int signaling_short(uint16_t bits, int bfloat) {
  const uint16_t magnitude = bits & 0x7fff;
  const uint16_t infinity = bfloat ? 0x7f80 : 0x7c00;
  const uint16_t quiet = bfloat ? 0x7fc0 : 0x7e00;
  return magnitude > infinity && magnitude < quiet;
}

int short_unary_vectors(const char *format, int (*operation)(mpfr_ptr, mpfr_srcptr, mpfr_rnd_t)) {
  const int bfloat = !strcmp(format, "bf16");
  if (!operation || (!bfloat && strcmp(format, "b16")) || set_short_range(bfloat)) return 2;
  mpfr_t input, output;
  mpfr_init2(input, 24);
  mpfr_init2(output, bfloat ? 8 : 11);
  for (uint32_t bits = 0; bits < 65536; ++bits) {
    if (operation == mpfr_rec_sqrt && bits == 0x8000) {
      /* CORE-MATH evaluates 1/sqrt(-0) as negative infinity. */
      mpfr_set_inf(output, -1);
      write_short(output, 0, bfloat);
      continue;
    }
    mpfr_set_flt(input, decode_short((uint16_t)bits, bfloat), MPFR_RNDN);
    const int inexact = operation(output, input, MPFR_RNDN);
    write_short(output, inexact, bfloat);
  }
  mpfr_clears(input, output, (mpfr_ptr)0);
  return ferror(stdout) ? 2 : 0;
}

int short_binary_vectors(const char *format, int (*operation)(mpfr_ptr, mpfr_srcptr, mpfr_srcptr, mpfr_rnd_t)) {
  const int bfloat = !strcmp(format, "bf16");
  if (!operation || (!bfloat && strcmp(format, "b16")) || set_short_range(bfloat)) return 2;
  mpfr_t left, right, output;
  mpfr_inits2(24, left, right, (mpfr_ptr)0);
  mpfr_init2(output, bfloat ? 8 : 11);
  unsigned char row[4];
  size_t read;
  while ((read = fread(row, 1, sizeof row, stdin)) == sizeof row) {
    const uint16_t a = row[0] | (row[1] << 8), b = row[2] | (row[3] << 8);
    if (signaling_short(a, bfloat) || signaling_short(b, bfloat)) {
      /* hypot, pow and MPFR can ignore a quiet NaN on certain inputs.
         The C operations also propagate a signaling NaN in those cases. */
      mpfr_set_nan(output);
      write_short(output, 0, bfloat);
    } else {
      mpfr_set_flt(left, decode_short(a, bfloat), MPFR_RNDN);
      mpfr_set_flt(right, decode_short(b, bfloat), MPFR_RNDN);
      const int inexact = operation(output, left, right, MPFR_RNDN);
      write_short(output, inexact, bfloat);
    }
  }
  mpfr_clears(left, right, output, (mpfr_ptr)0);
  return read || ferror(stdin) || ferror(stdout) ? 2 : 0;
}
