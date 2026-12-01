/* Native reference, built from the pinned C kernels with dynamic rounding. */
#include <fenv.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#define KERNEL32(symbol) extern float symbol(float);
#define KERNEL32_BINARY(symbol) extern float symbol(float, float);
#define KERNEL32_PAIR(symbol) extern void symbol(float, float *, float *);
#define KERNEL64_UNARY(symbol) extern double symbol(double);
#define KERNEL64_BINARY(symbol) extern double symbol(double, double);
#define KERNEL64_PAIR(symbol) extern void symbol(double, double *, double *);
#include "kernels.h"
#undef KERNEL32
#undef KERNEL32_BINARY
#undef KERNEL32_PAIR
#undef KERNEL64_UNARY
#undef KERNEL64_BINARY
#undef KERNEL64_PAIR

static const struct {
  const char *name;
  size_t width;
  size_t input_size;
  size_t output_size;
  union {
    float (*unary32)(float);
    float (*binary32)(float, float);
    void (*pair32)(float, float *, float *);
    double (*unary64)(double);
    double (*binary64)(double, double);
    void (*pair64)(double, double *, double *);
  } call;
} kernels[] = {
#define KERNEL32(symbol) {#symbol, 4, 4, 4, {.unary32 = symbol}},
#define KERNEL32_BINARY(symbol) {#symbol, 4, 8, 4, {.binary32 = symbol}},
#define KERNEL32_PAIR(symbol) {#symbol, 4, 4, 8, {.pair32 = symbol}},
#define KERNEL64_UNARY(symbol) {#symbol, 8, 8, 8, {.unary64 = symbol}},
#define KERNEL64_BINARY(symbol) {#symbol, 8, 16, 8, {.binary64 = symbol}},
#define KERNEL64_PAIR(symbol) {#symbol, 8, 8, 16, {.pair64 = symbol}},
#include "kernels.h"
#undef KERNEL32
#undef KERNEL32_BINARY
#undef KERNEL32_PAIR
#undef KERNEL64_UNARY
#undef KERNEL64_BINARY
#undef KERNEL64_PAIR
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
  const size_t output_size = kernels[kernel].output_size;
  unsigned char bytes[16];
  size_t count;
  while ((count = fread(bytes, 1, input_size, stdin)) == input_size) {
    uint64_t result[2];
    if (kernels[kernel].width == 4) {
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
    } else {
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
    }
    for (size_t i = 0; i < output_size; ++i) bytes[i] = (unsigned char)(result[i / 8] >> (8 * (i % 8)));
    if (fwrite(bytes, 1, output_size, stdout) != output_size) return 1;
  }
  if (count || ferror(stdin) || fflush(stdout)) return 1;
  return 0;
}
