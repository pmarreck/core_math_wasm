#define MPFR_WANT_FLOAT128
#include <mpfr.h>
#include <quadmath.h>
#include <inttypes.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <ctype.h>

typedef union {
  __float128 value;
  struct { uint64_t low, high; } bits;
} Binary128;

_Static_assert(__BYTE_ORDER__ == __ORDER_LITTLE_ENDIAN__, "requires little-endian binary128");
_Static_assert(sizeof(Binary128) == 16, "requires the IEEE binary128 representation");

typedef int (*Unary)(mpfr_ptr, mpfr_srcptr, mpfr_rnd_t);
static Unary unary;
typedef int (*Binary)(mpfr_ptr, mpfr_srcptr, mpfr_srcptr, mpfr_rnd_t);
static Binary evaluate_binary;
static mpfr_t left, right, result;
static uint64_t state = UINT64_C(0x1cd78caef69395ad);

static uint64_t next(void) {
  state ^= state << 13;
  state ^= state >> 7;
  state ^= state << 17;
  return state;
}

static int snan(Binary128 x) {
  uint64_t magnitude = x.bits.high & UINT64_C(0x7fffffffffffffff);
  return magnitude >= UINT64_C(0x7fff000000000000) &&
    magnitude < UINT64_C(0x7fff800000000000) &&
    (magnitude > UINT64_C(0x7fff000000000000) || x.bits.low != 0);
}

static Binary128 parse(char *text, char **rest) {
  while (isspace((unsigned char)*text)) ++text;
  char *name = text + (*text == '-' || *text == '+');
  if (!strncmp(name, "snan", 4) || !strncmp(name, "qnan", 4)) {
    *rest = name + 4;
    uint64_t sign = *text == '-' ? UINT64_C(0x8000000000000000) : 0;
    if (*name == 's') return (Binary128){.bits = {1, sign | UINT64_C(0x7fff000000000000)}};
    return (Binary128){.bits = {0, sign | UINT64_C(0x7fff800000000000)}};
  }
  Binary128 x = {.value = strtoflt128(text, rest)};
  if (*rest == text) {
    fprintf(stderr, "Invalid binary128 argument: %s", text);
    exit(2);
  }
  return x;
}

static void run_case(Binary128 x, Binary128 y, int binary) {
  mpfr_set_float128(left, x.value, MPFR_RNDN);
  int inexact;
  if (binary) {
    if (evaluate_binary == mpfr_hypot && (snan(x) || snan(y))) {
      mpfr_set_nan(result);
      inexact = 0;
    } else {
      mpfr_set_float128(right, y.value, MPFR_RNDN);
      inexact = evaluate_binary(result, left, right, MPFR_RNDN);
    }
  } else if (unary == mpfr_rec_sqrt && x.bits.low == 0 && x.bits.high == UINT64_C(0x8000000000000000)) {
    mpfr_set_inf(result, -1);
    inexact = 0;
  } else inexact = unary(result, left, MPFR_RNDN);
  if (mpfr_number_p(result) && !mpfr_zero_p(result)) mpfr_subnormalize(result, inexact, MPFR_RNDN);
  Binary128 out = {.value = mpfr_get_float128(result, MPFR_RNDN)};
  printf("%016" PRIx64 "%016" PRIx64, x.bits.high, x.bits.low);
  if (binary) printf(" %016" PRIx64 "%016" PRIx64, y.bits.high, y.bits.low);
  printf(" %016" PRIx64 "%016" PRIx64 "\n", out.bits.high, out.bits.low);
}

static void boundaries(int binary) {
  const Binary128 edges[] = {
    {.bits = {0, 0}}, {.bits = {0, UINT64_C(0x8000000000000000)}},
    {.bits = {1, 0}}, {.bits = {1, UINT64_C(0x8000000000000000)}},
    {.bits = {UINT64_MAX, UINT64_C(0x0000ffffffffffff)}},
    {.bits = {0, UINT64_C(0x0001000000000000)}},
    {.bits = {1, UINT64_C(0x3fff000000000000)}},
    {.bits = {UINT64_MAX, UINT64_C(0x7ffeffffffffffff)}},
    {.bits = {0, UINT64_C(0x7fff000000000000)}},
    {.bits = {0, UINT64_C(0xffff000000000000)}},
    {.bits = {1, UINT64_C(0x7fff000000000000)}},
    {.bits = {1, UINT64_C(0x7fff800000000000)}},
    {.value = 0.5Q}, {.value = 1.0Q}, {.value = 2.0Q}, {.value = 3.0Q},
    {.value = 4.0Q}, {.value = -1.0Q},
  };
  for (size_t i = 0; i < sizeof edges / sizeof *edges; ++i) {
    if (!binary) run_case(edges[i], (Binary128){0}, 0);
    else for (size_t j = 0; j < sizeof edges / sizeof *edges; ++j)
      run_case(edges[i], edges[j], 1);
  }
}

int main(int argc, char **argv) {
  if (argc != 4 ||
      (strcmp(argv[2], "sample") && strcmp(argv[2], "full"))) return 2;
  evaluate_binary = !strcmp(argv[1], "hypot") ? mpfr_hypot : !strcmp(argv[1], "atan2") ? mpfr_atan2 : NULL;
  const int binary = evaluate_binary != NULL, full = !strcmp(argv[2], "full");
  const int mirror = evaluate_binary == mpfr_atan2 || !strcmp(argv[1], "asin") ||
    !strcmp(argv[1], "atan") || !strcmp(argv[1], "sin") || !strcmp(argv[1], "cos") || !strcmp(argv[1], "tan");
  const struct { const char *name; Unary operation; } operations[] = {
    {"sqrt", mpfr_sqrt}, {"cbrt", mpfr_cbrt}, {"rsqrt", mpfr_rec_sqrt},
    {"exp", mpfr_exp}, {"exp2", mpfr_exp2}, {"exp10", mpfr_exp10},
    {"expm1", mpfr_expm1}, {"log", mpfr_log},
    {"asin", mpfr_asin}, {"acos", mpfr_acos}, {"atan", mpfr_atan},
    {"sin", mpfr_sin}, {"cos", mpfr_cos}, {"tan", mpfr_tan},
  };
  for (size_t i = 0; i < sizeof operations / sizeof operations[0]; ++i)
    if (!strcmp(argv[1], operations[i].name)) unary = operations[i].operation;
  if (!binary && !unary) return 2;
  FILE *input = fopen(argv[3], "r");
  if (!input) { perror(argv[3]); return 2; }
  if (mpfr_set_emin(-16493) || mpfr_set_emax(16384)) return 2;
  mpfr_inits2(113, left, right, result, (mpfr_ptr)0);
  boundaries(binary);
  char line[256];
  size_t rows = 0, annotations = 0;
  while (fgets(line, sizeof line, input)) {
    char *start = line, *end;
    while (isspace((unsigned char)*start)) ++start;
    if (!*start || *start == '#') continue;
    if ((unary == mpfr_exp2 && !strcmp(start, "Error 10290\n")) ||
        (unary == mpfr_acos && !strcmp(start, "x***\n")) ||
        (unary == mpfr_tan && !strcmp(start, "***\n"))) {
      ++annotations;
      continue;
    }
    const size_t index = rows++;
    if (!full && index >= 128 && index % 1021) continue;
    Binary128 x = parse(start, &end), y = {0};
    if (binary) {
      while (*end && (isspace((unsigned char)*end) || strchr(",|;&", *end))) ++end;
      y = parse(end, &end);
    }
    while (isspace((unsigned char)*end)) ++end;
    if (*end && *end != '#') {
      fprintf(stderr, "Unexpected annotation at row %zu: %s", rows, end);
      return 2;
    }
    run_case(x, y, binary);
    if (mirror) {
      x.bits.high ^= UINT64_C(0x8000000000000000);
      run_case(x, y, binary);
    }
  }
  if (!rows || ferror(input) || fclose(input)) return 2;
  const size_t expected_annotations = unary == mpfr_exp2 ? 2 : unary == mpfr_acos || unary == mpfr_tan ? 1 : 0;
  if (annotations != expected_annotations) return 2;
  for (int i = 0; i < 4096; ++i) {
    const uint64_t xl = next(), xh = next(), yl = next(), yh = next();
    run_case((Binary128){.bits = {xl, xh}}, (Binary128){.bits = {yl, yh}}, binary);
  }
  mpfr_clears(left, right, result, (mpfr_ptr)0);
  mpfr_free_cache();
  return ferror(stdout) ? 2 : 0;
}
