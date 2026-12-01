/* Native reference, built from the pinned C kernels with dynamic rounding. */
#include <fenv.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#define KERNEL32(symbol) extern float symbol(float);
#define KERNEL64_UNARY(symbol) extern double symbol(double);
#define KERNEL64_BINARY(symbol) extern double symbol(double, double);
#include "kernels.h"
#undef KERNEL32
#undef KERNEL64_UNARY
#undef KERNEL64_BINARY

static const struct {
  const char *name;
  size_t input_size;
  union { float (*unary32)(float); double (*unary64)(double); double (*binary64)(double, double); } call;
} kernels[] = {
#define KERNEL32(symbol) {#symbol, 4, {.unary32 = symbol}},
#define KERNEL64_UNARY(symbol) {#symbol, 8, {.unary64 = symbol}},
#define KERNEL64_BINARY(symbol) {#symbol, 16, {.binary64 = symbol}},
#include "kernels.h"
#undef KERNEL32
#undef KERNEL64_UNARY
#undef KERNEL64_BINARY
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
  const size_t input_size = kernels[kernel].input_size;
  const size_t output_size = input_size == 4 ? 4 : 8;
  unsigned char bytes[16];
  size_t count;
  while ((count = fread(bytes, 1, input_size, stdin)) == input_size) {
    uint64_t result;
    if (input_size == 4) {
      uint32_t bits = (uint32_t)read_bits(bytes, 4);
      float value;
      memcpy(&value, &bits, sizeof(bits));
      value = kernels[kernel].call.unary32(value);
      memcpy(&bits, &value, sizeof(bits));
      result = bits;
    } else {
      const uint64_t first_bits = read_bits(bytes, 8);
      double first, value;
      memcpy(&first, &first_bits, sizeof(first));
      if (input_size == 8) {
        value = kernels[kernel].call.unary64(first);
      } else {
        const uint64_t second_bits = read_bits(bytes + 8, 8);
        double second;
        memcpy(&second, &second_bits, sizeof(second));
        value = kernels[kernel].call.binary64(first, second);
      }
      memcpy(&result, &value, sizeof(result));
    }
    for (size_t i = 0; i < output_size; ++i) bytes[i] = (unsigned char)(result >> (8 * i));
    if (fwrite(bytes, 1, output_size, stdout) != output_size) return 1;
  }
  if (count || ferror(stdin) || fflush(stdout)) return 1;
  return 0;
}
