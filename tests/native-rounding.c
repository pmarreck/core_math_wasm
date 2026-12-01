/* Native reference, built from the pinned C kernels with dynamic rounding. */
#include <fenv.h>
#include <float.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#define KERNEL16(symbol) extern _Float16 symbol(_Float16);
#define KERNEL16_BINARY(symbol) extern _Float16 symbol(_Float16, _Float16);
#define KERNEL16_PAIR(symbol) extern void symbol(_Float16, _Float16 *, _Float16 *);
#define KERNELBF16(symbol) extern __bf16 symbol(__bf16);
#define KERNELBF16_BINARY(symbol) extern __bf16 symbol(__bf16, __bf16);
#define KERNELBF16_PAIR(symbol) extern void symbol(__bf16, __bf16 *, __bf16 *);
#define KERNEL32(symbol) extern float symbol(float);
#define KERNEL32_BINARY(symbol) extern float symbol(float, float);
#define KERNEL32_PAIR(symbol) extern void symbol(float, float *, float *);
#define KERNEL64_UNARY(symbol) extern double symbol(double);
#define KERNEL64_BINARY(symbol) extern double symbol(double, double);
#define KERNEL64_PAIR(symbol) extern void symbol(double, double *, double *);
#define KERNEL80_UNARY(symbol) extern long double symbol(long double);
#define KERNEL80_BINARY(symbol) extern long double symbol(long double, long double);
#define KERNEL128_UNARY(symbol) extern __float128 symbol(__float128);
#define KERNEL128_BINARY(symbol) extern __float128 symbol(__float128, __float128);
#include "kernels.h"
#undef KERNEL16
#undef KERNEL16_BINARY
#undef KERNEL16_PAIR
#undef KERNELBF16
#undef KERNELBF16_BINARY
#undef KERNELBF16_PAIR
#undef KERNEL32
#undef KERNEL32_BINARY
#undef KERNEL32_PAIR
#undef KERNEL64_UNARY
#undef KERNEL64_BINARY
#undef KERNEL64_PAIR
#undef KERNEL80_UNARY
#undef KERNEL80_BINARY
#undef KERNEL128_UNARY
#undef KERNEL128_BINARY

enum FloatFormat { binary16, bfloat16, binary32, binary64, binary80, binary128 };

static const struct {
  const char *name;
  enum FloatFormat format;
  size_t input_size;
  size_t output_size;
  union {
    _Float16 (*unary16)(_Float16);
    _Float16 (*binary16)(_Float16, _Float16);
    void (*pair16)(_Float16, _Float16 *, _Float16 *);
    __bf16 (*unary_bf16)(__bf16);
    __bf16 (*binary_bf16)(__bf16, __bf16);
    void (*pair_bf16)(__bf16, __bf16 *, __bf16 *);
    float (*unary32)(float);
    float (*binary32)(float, float);
    void (*pair32)(float, float *, float *);
    double (*unary64)(double);
    double (*binary64)(double, double);
    void (*pair64)(double, double *, double *);
    long double (*unary80)(long double);
    long double (*binary80)(long double, long double);
    __float128 (*unary128)(__float128);
    __float128 (*binary128)(__float128, __float128);
  } call;
} kernels[] = {
#define KERNEL16(symbol) {#symbol, binary16, 2, 2, {.unary16 = symbol}},
#define KERNEL16_BINARY(symbol) {#symbol, binary16, 4, 2, {.binary16 = symbol}},
#define KERNEL16_PAIR(symbol) {#symbol, binary16, 2, 4, {.pair16 = symbol}},
#define KERNELBF16(symbol) {#symbol, bfloat16, 2, 2, {.unary_bf16 = symbol}},
#define KERNELBF16_BINARY(symbol) {#symbol, bfloat16, 4, 2, {.binary_bf16 = symbol}},
#define KERNELBF16_PAIR(symbol) {#symbol, bfloat16, 2, 4, {.pair_bf16 = symbol}},
#define KERNEL32(symbol) {#symbol, binary32, 4, 4, {.unary32 = symbol}},
#define KERNEL32_BINARY(symbol) {#symbol, binary32, 8, 4, {.binary32 = symbol}},
#define KERNEL32_PAIR(symbol) {#symbol, binary32, 4, 8, {.pair32 = symbol}},
#define KERNEL64_UNARY(symbol) {#symbol, binary64, 8, 8, {.unary64 = symbol}},
#define KERNEL64_BINARY(symbol) {#symbol, binary64, 16, 8, {.binary64 = symbol}},
#define KERNEL64_PAIR(symbol) {#symbol, binary64, 8, 16, {.pair64 = symbol}},
#define KERNEL80_UNARY(symbol) {#symbol, binary80, 16, 16, {.unary80 = symbol}},
#define KERNEL80_BINARY(symbol) {#symbol, binary80, 32, 16, {.binary80 = symbol}},
#define KERNEL128_UNARY(symbol) {#symbol, binary128, 16, 16, {.unary128 = symbol}},
#define KERNEL128_BINARY(symbol) {#symbol, binary128, 32, 16, {.binary128 = symbol}},
#include "kernels.h"
#undef KERNEL16
#undef KERNEL16_BINARY
#undef KERNEL16_PAIR
#undef KERNELBF16
#undef KERNELBF16_BINARY
#undef KERNELBF16_PAIR
#undef KERNEL32
#undef KERNEL32_BINARY
#undef KERNEL32_PAIR
#undef KERNEL64_UNARY
#undef KERNEL64_BINARY
#undef KERNEL64_PAIR
#undef KERNEL80_UNARY
#undef KERNEL80_BINARY
#undef KERNEL128_UNARY
#undef KERNEL128_BINARY
};

static const struct { const char *name; int direction; } modes[] = {
  {"nearest_even", FE_TONEAREST},
  {"downward", FE_DOWNWARD},
  {"upward", FE_UPWARD},
  {"toward_zero", FE_TOWARDZERO},
};

static uint64_t read_bits(const unsigned char *bytes, size_t size) {
  uint64_t bits = 0;
  for (size_t i = 0; i < size; ++i) bits |= (uint64_t)bytes[i] << (8 * i);
  return bits;
}

int main(int argc, char **argv) {
  if (argc != 3) {
    fputs("Usage: core-math-native-reference MODE SYMBOL < inputs.le > outputs.le\n", stderr);
    return 2;
  }
  size_t kernel = 0;
  while (kernel < sizeof(kernels) / sizeof(kernels[0]) && strcmp(argv[2], kernels[kernel].name)) ++kernel;
  size_t mode = 0;
  while (mode < sizeof(modes) / sizeof(modes[0]) && strcmp(argv[1], modes[mode].name)) ++mode;
  if (kernel == sizeof(kernels) / sizeof(kernels[0]) || mode == sizeof(modes) / sizeof(modes[0]) ||
      fesetround(modes[mode].direction) || fegetround() != modes[mode].direction) {
    fputs("Unknown kernel or unsupported rounding mode\n", stderr);
    return 2;
  }

  _Static_assert(sizeof(float) == sizeof(uint32_t), "requires binary32 float");
  _Static_assert(sizeof(double) == sizeof(uint64_t), "requires binary64 double");
  _Static_assert(LDBL_MANT_DIG == 64 && sizeof(long double) == 16, "requires x87 binary80");
  _Static_assert(sizeof(__float128) == 16 && __BYTE_ORDER__ == __ORDER_LITTLE_ENDIAN__,
                 "requires little-endian binary128");
  _Static_assert(sizeof(_Float16) == sizeof(uint16_t) && sizeof(__bf16) == sizeof(uint16_t),
                 "requires both binary16 encodings");
  const size_t input_size = kernels[kernel].input_size;
  const size_t output_size = kernels[kernel].output_size;
  const enum FloatFormat format = kernels[kernel].format;
  unsigned char bytes[32];
  size_t count;
  while ((count = fread(bytes, 1, input_size, stdin)) == input_size) {
    uint64_t result[2];
    if (format == binary16) {
      typedef union { uint16_t bits; _Float16 value; } Cell;
      Cell cell = {.bits = (uint16_t)read_bits(bytes,2)}, cosine = {.bits = 0};
      if (output_size == 4) {
        kernels[kernel].call.pair16(cell.value, &cell.value, &cosine.value);
      } else if (input_size == 4) {
        const Cell rhs = {.bits = (uint16_t)read_bits(bytes + 2,2)};
        cell.value = kernels[kernel].call.binary16(cell.value, rhs.value);
      } else cell.value = kernels[kernel].call.unary16(cell.value);
      result[0] = cell.bits | ((uint64_t)cosine.bits << 16);
    } else if (format == bfloat16) {
      typedef union { uint16_t bits; __bf16 value; } Cell;
      Cell cell = {.bits = (uint16_t)read_bits(bytes,2)}, cosine = {.bits = 0};
      if (output_size == 4) {
        kernels[kernel].call.pair_bf16(cell.value, &cell.value, &cosine.value);
      } else if (input_size == 4) {
        const Cell rhs = {.bits = (uint16_t)read_bits(bytes + 2,2)};
        cell.value = kernels[kernel].call.binary_bf16(cell.value, rhs.value);
      } else cell.value = kernels[kernel].call.unary_bf16(cell.value);
      result[0] = cell.bits | ((uint64_t)cosine.bits << 16);
    } else if (format == binary32) {
      uint32_t bits = (uint32_t)read_bits(bytes, 4);
      uint32_t second_bits = 0;
      float value;
      memcpy(&value, &bits, sizeof(bits));
      if (output_size == 8) {
        float cosine;
        kernels[kernel].call.pair32(value, &value, &cosine);
        memcpy(&second_bits, &cosine, sizeof(cosine));
      } else if (input_size == 8) {
        second_bits = (uint32_t)read_bits(bytes + 4, 4);
        float second;
        memcpy(&second, &second_bits, sizeof(second));
        value = kernels[kernel].call.binary32(value, second);
      } else value = kernels[kernel].call.unary32(value);
      memcpy(&bits, &value, sizeof(bits));
      result[0] = bits | ((uint64_t)second_bits << 32);
    } else if (format == binary64) {
      const uint64_t first_bits = read_bits(bytes, 8);
      double first, value;
      memcpy(&first, &first_bits, sizeof(first));
      if (output_size == 16) {
        double cosine;
        kernels[kernel].call.pair64(first, &value, &cosine);
        memcpy(&result[1], &cosine, sizeof(cosine));
      } else if (input_size == 8) {
        value = kernels[kernel].call.unary64(first);
      } else {
        const uint64_t second_bits = read_bits(bytes + 8, 8);
        double second;
        memcpy(&second, &second_bits, sizeof(second));
        value = kernels[kernel].call.binary64(first, second);
      }
      memcpy(&result[0], &value, sizeof(value));
    } else if (format == binary80) {
      typedef union { long double value; struct { uint64_t low; uint16_t high; } bits; } Cell;
      const Cell input = {.bits = {read_bits(bytes,8), read_bits(bytes+8,2)}};
      Cell out;
      if (input_size == 32) {
        const Cell right = {.bits = {read_bits(bytes+16,8), read_bits(bytes+24,2)}};
        out.value = kernels[kernel].call.binary80(input.value, right.value);
      } else {
        out.value = kernels[kernel].call.unary80(input.value);
      }
      result[0] = out.bits.low;
      result[1] = out.bits.high;
      // x87 aliases pseudo-denormals to the equivalent canonical normal.
      if (!(out.bits.high & 0x7fff) && out.bits.low >> 63) result[1] |= 1;
    } else {
      typedef union { __float128 value; uint64_t bits[2]; } Cell;
      const Cell left = {.bits = {read_bits(bytes, 8), read_bits(bytes + 8, 8)}};
      Cell out;
      if (input_size == 32) {
        const Cell right = {.bits = {read_bits(bytes + 16, 8), read_bits(bytes + 24, 8)}};
        out.value = kernels[kernel].call.binary128(left.value, right.value);
      } else out.value = kernels[kernel].call.unary128(left.value);
      result[0] = out.bits[0];
      result[1] = out.bits[1];
    }
    for (size_t i = 0; i < output_size; ++i) bytes[i] = (unsigned char)(result[i / 8] >> (8 * (i % 8)));
    if (fwrite(bytes, 1, output_size, stdout) != output_size) return 1;
  }
  if (count || ferror(stdin) || fflush(stdout)) return 1;
  return 0;
}
