/* Independent MPFR oracle. Never links CORE-MATH or a host libm substitute. */
#include <mpfr.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <inttypes.h>
#include <ctype.h>
#include <math.h>

static mpfr_t a, b, c, lo, hi;
static mpfr_rnd_t scalar_rounding = MPFR_RNDN;
typedef int (*unary)(mpfr_ptr, mpfr_srcptr, mpfr_rnd_t);
typedef int (*binary)(mpfr_ptr, mpfr_srcptr, mpfr_srcptr, mpfr_rnd_t);
int short_unary_vectors(const char *format, unary operation);
int short_binary_vectors(const char *format, binary operation);
static unary unary_function(const char *name);
static int log_abs_gamma(mpfr_ptr out, mpfr_srcptr x, mpfr_rnd_t rounding) {
  int sign;
  return mpfr_lgamma(out, &sign, x, rounding);
}
static uint64_t state = UINT64_C(0x63db128ea7819fc5);
static uint64_t next(void) {
  state ^= state << 13; state ^= state >> 7; state ^= state << 17;
  return state;
}
static uint32_t bits32(float x) { uint32_t u; memcpy(&u, &x, 4); return u; }
static float float32(uint32_t u) { float x; memcpy(&x, &u, 4); return x; }
static uint64_t bits64(double x) { uint64_t u; memcpy(&u, &x, 8); return u; }
static double float64(uint64_t u) { double x; memcpy(&x, &u, 8); return x; }
static int nan32(uint32_t u) { return (u & 0x7fffffff) > 0x7f800000; }
static int nan64(uint64_t u) { return (u & UINT64_C(0x7fffffffffffffff)) > UINT64_C(0x7ff0000000000000); }
static int signaling64(uint64_t u) { return nan64(u) && !(u & UINT64_C(0x0008000000000000)); }

static uint64_t certify_binary64(unary f, binary g, uint64_t first, uint64_t second) {
  // IEEE hypot and pow propagate signaling NaNs in cases where quiet NaNs
  // can be ignored. MPFR only provides quiet NaNs.
  if ((g == mpfr_hypot || g == mpfr_pow) && (signaling64(first) || signaling64(second)))
    return UINT64_C(0x7ff8000000000000);
  // CORE-MATH defines rsqrt(-0) as 1/sqrt(-0). MPFR's reciprocal square-root
  // function returns positive infinity for either zero encoding.
  if (f == mpfr_rec_sqrt && first == UINT64_C(0x8000000000000000)) return UINT64_C(0xfff0000000000000);
  mpfr_set_d(a, float64(first), MPFR_RNDN);
  if (!f) mpfr_set_d(b, float64(second), MPFR_RNDN);
  const int inexact = f ? f(lo, a, MPFR_RNDN) : g(lo, a, b, MPFR_RNDN);
  if (mpfr_number_p(lo) && !mpfr_zero_p(lo))
    mpfr_subnormalize(lo, inexact, MPFR_RNDN);
  return bits64(mpfr_get_d(lo, MPFR_RNDN));
}

static void binary64_case(binary g, uint64_t y, uint64_t x) {
  const uint64_t result = certify_binary64(NULL, g, y, x);
  printf("%016" PRIx64 " %016" PRIx64 " %016" PRIx64 "\n", y, x, result);
}

static uint64_t parse_binary64(char *text, char **rest) {
  while (isspace((unsigned char)*text)) ++text;
  char *kind = text + (*text == '+' || *text == '-');
  if (!strncmp(kind, "snan", 4) || !strncmp(kind, "qnan", 4)) {
    *rest = kind + 4;
    const uint64_t nan = *kind == 's' ? UINT64_C(0x7ff0000000000001) : UINT64_C(0x7ff8000000000000);
    return nan | (text[0] == '-' ? UINT64_C(0x8000000000000000) : 0);
  }
  const double value = strtod(text, rest);
  if (*rest == text) {
    fputs("Invalid binary64 operand\n", stderr);
    exit(2);
  }
  return bits64(value);
}

static void shaped64_edges(binary operation) {
  const uint64_t inputs[] = {0,0x8000000000000000,1,0x8000000000000001,
    0x0010000000000000,0x8010000000000000,0x3ff0000000000000,0xbff0000000000000,
    0x4000000000000000,0xc000000000000000,0x3fe0000000000000,0xbfe0000000000000,
    0x7ff0000000000000,0xfff0000000000000,0x7ff8000000000001,0x7ff0000000000001};
  for (unsigned i = 0; i < sizeof inputs / sizeof *inputs; ++i)
    for (unsigned j = 0; j < sizeof inputs / sizeof *inputs; ++j)
      binary64_case(operation, inputs[i], inputs[j]);
}

static int binary64_vectors(binary g, const char *path, int full) {
  FILE *source = fopen(path, "r");
  if (!source) { perror(path); return 2; }
  if (mpfr_set_emin(-1073) || mpfr_set_emax(1024)) return 2;
  mpfr_inits2(53, a, b, lo, (mpfr_ptr)0);
  const int power = g == mpfr_pow;
  const int sample = power || g == mpfr_atan2pi;
  if (sample) shaped64_edges(g);
  char line[256];
  size_t cases = 0;
  while (fgets(line, sizeof line, source)) {
    char *start = line, *rest;
    while (isspace((unsigned char)*start)) ++start;
    if (!*start || *start == '#') continue;
    const size_t index = cases++;
    if (sample && !full && index >= 128 && index % 1021 != 0) continue;
    const uint64_t y = parse_binary64(start, &rest);
    while (isspace((unsigned char)*rest)) ++rest;
    if (*rest != ',') { fputs("Expected comma in binary64 corpus\n", stderr); return 2; }
    const uint64_t x = parse_binary64(rest + 1, &rest);
    while (isspace((unsigned char)*rest)) ++rest;
    // Four pinned atan2pi rows use diagnostic notation, two with a label.
    if (g == mpfr_atan2pi && !strncmp(rest, "):", 2)) {
      rest += !strncmp(rest, "): Exception", 12) ? 12 : 2;
      while (isspace((unsigned char)*rest)) ++rest;
    }
    if (*rest && *rest != '#') {
      fprintf(stderr, "%s data row %zu has an unknown operand annotation: %s", path, cases, rest);
      return 2;
    }
    if (full && !power) {
      // The pinned checker requests both independent sign mirrors and swap.
      const uint64_t sign = UINT64_C(0x8000000000000000);
      for (int swap = 0; swap < 2; ++swap)
        for (int first_sign = 0; first_sign < 2; ++first_sign)
          for (int second_sign = 0; second_sign < 2; ++second_sign)
            binary64_case(g, (swap ? x : y) ^ (sign * first_sign),
                       (swap ? y : x) ^ (sign * second_sign));
    } else binary64_case(g, y, x);
  }
  if (!cases || ferror(source) || fclose(source)) return 2;
  for (int i = 0; i < 4096; ++i) {
    const uint64_t y = next(), x = next();
    binary64_case(g, y, x);
  }
  mpfr_clears(a,b,lo,(mpfr_ptr)0);
  mpfr_free_cache();
  return ferror(stdout) ? 2 : 0;
}

static void unary64_case(const char *name, unary f, uint64_t bits) {
  const uint64_t result = certify_binary64(f, NULL, bits, 0);
  printf("%016" PRIx64 " %016" PRIx64, bits, result);
  if (!strcmp(name, "sincos")) {
    printf(" %016" PRIx64, certify_binary64(mpfr_cos, NULL, bits, 0));
  }
  putchar('\n');
}

static int unary64_vectors(const char *name, const char *path, int full, int mirror) {
  const int pair = !strcmp(name, "sincos");
  unary f = pair ? mpfr_sin : unary_function(name);
  if (!f) return 2;
  FILE *source = fopen(path, "r");
  if (!source) { perror(path); return 2; }
  if (mpfr_set_emin(-1073) || mpfr_set_emax(1024)) return 2;
  mpfr_inits2(53, a, lo, (mpfr_ptr)0);
  const uint64_t edges[] = {0, 1, 0x000fffffffffffff, 0x0010000000000000, 0x3e40000000000000,
    0x3e50000000000000, 0x3ff0000000000000, 0x400921fb54442d18, 0x41e0000000000000,
    0x7fefffffffffffff, 0x7ff0000000000000, 0x7ff0000000000001, 0x7ff8000000000000};
  const uint64_t sign = UINT64_C(0x8000000000000000);
  for (unsigned i = 0; i < sizeof edges / sizeof *edges; ++i) {
    for (int delta = -1; delta <= 1; ++delta) {
      const uint64_t bits = edges[i] + delta;
      unary64_case(name, f, bits);
      unary64_case(name, f, bits ^ sign);
    }
  }
  if (!full && !strcmp(name, "asinpi")) {
    // Upstream subnormal regressions sit beyond the deterministic sample.
    const uint64_t tiny[] = {0x00059af9a1194efe, 0x00159af9a1194efe,
                            0x00259af9a1194efe, 0x00359af9a1194efe};
    for (size_t i = 0; i < sizeof tiny / sizeof *tiny; ++i) {
      unary64_case(name, f, tiny[i]);
      unary64_case(name, f, tiny[i] ^ sign);
    }
  }
  if (pair) {
    // First range-reduction midpoint (pi / 2^15) and the split reduction cutoff.
    const uint64_t pair_edges[] = {0x3f1921fb54442d18, 0x40b0000000000000};
    for (unsigned i = 0; i < sizeof pair_edges / sizeof *pair_edges; ++i) {
      for (int delta = -1; delta <= 1; ++delta) {
        const uint64_t bits = pair_edges[i] + delta;
        unary64_case(name, f, bits);
        unary64_case(name, f, bits ^ sign);
      }
    }
  }
  char line[256];
  size_t rows = 0;
  while (fgets(line, sizeof line, source)) {
    char *start = line, *rest;
    while (isspace((unsigned char)*start)) ++start;
    if (!*start || *start == '#') continue;
    const size_t index = rows++;
    if (!pair && !full && index >= 128 && index % 1021 != 0) continue;
    const uint64_t bits = parse_binary64(start, &rest);
    while (isspace((unsigned char)*rest)) ++rest;
    // Three pinned sine rows include a decimal difficulty annotation.
    while (isdigit((unsigned char)*rest)) ++rest;
    while (isspace((unsigned char)*rest)) ++rest;
    if (*rest && *rest != '#') {
      fprintf(stderr, "%s data row %zu has an unknown operand annotation: %s", path, rows, rest);
      return 2;
    }
    unary64_case(name, f, bits);
    if (mirror) unary64_case(name, f, bits ^ sign);
  }
  if (!rows || ferror(source) || fclose(source)) return 2;
  for (int i = 0; i < 4096; ++i) unary64_case(name, f, next());
  mpfr_clears(a,lo,(mpfr_ptr)0);
  mpfr_free_cache();
  return ferror(stdout) ? 2 : 0;
}

static int signaling32(uint32_t bits) {
  return nan32(bits) && !(bits & UINT32_C(0x00400000));
}

static int compound(mpfr_ptr out, mpfr_srcptr x, mpfr_srcptr y, mpfr_rnd_t mode) {
  if (!mpfr_nan_p(x) && mpfr_cmp_si(x, -1) < 0) {
    mpfr_set_nan(out);
    return 0;
  }
  /* The 192-bit temporary holds 1+x exactly for binary16, bfloat16, and binary32. */
  mpfr_add_ui(c, x, 1, MPFR_RNDN);
  return mpfr_pow(out, c, y, mode);
}

static uint32_t certify32(unary f, binary g, uint32_t x, uint32_t y) {
  if ((g == mpfr_hypot || g == mpfr_pow || g == compound) && (signaling32(x) || signaling32(y)))
    return UINT32_C(0x7fc00000);
  mpfr_set_flt(a, float32(x), MPFR_RNDN);
  if (g) mpfr_set_flt(b, float32(y), MPFR_RNDN);
  for (mpfr_prec_t precision = 256; precision <= 4096; precision *= 2) {
    mpfr_set_prec(lo, precision);
    mpfr_set_prec(hi, precision);
    const mpfr_flags_t exponent_flags = MPFR_FLAGS_OVERFLOW | MPFR_FLAGS_UNDERFLOW;
    mpfr_clear_flags();
    if (g) g(lo, a, b, MPFR_RNDD); else f(lo, a, MPFR_RNDD);
    const mpfr_flags_t lower = mpfr_flags_test(exponent_flags);
    mpfr_clear_flags();
    if (g) g(hi, a, b, MPFR_RNDU); else f(hi, a, MPFR_RNDU);
    const mpfr_flags_t limits = lower & mpfr_flags_test(exponent_flags);
    /* When both bounds hit MPFR's exponent limits, the result is already
       known to be far outside binary32's range. Use the finite nonzero bound
       so final directed conversion can distinguish overflow from infinity
       and a tiny nonzero result from exact zero. */
    if (limits & MPFR_FLAGS_OVERFLOW)
      return bits32(mpfr_get_flt(mpfr_inf_p(lo) ? hi : lo, scalar_rounding));
    if (limits & MPFR_FLAGS_UNDERFLOW)
      return bits32(mpfr_get_flt(mpfr_zero_p(lo) ? hi : lo, scalar_rounding));
    const uint32_t l = bits32(mpfr_get_flt(lo, scalar_rounding));
    const uint32_t h = bits32(mpfr_get_flt(hi, scalar_rounding));
    if (l == h || (nan32(l) && nan32(h))) return l;
  }
  fprintf(stderr, "MPFR binary32 interval undecided: %08x %08x\n", x, y);
  exit(2);
}

static void shaped32_case(binary g, uint32_t x, uint32_t y) {
  if (g) printf("%08x %08x %08x\n", x, y, certify32(NULL, g, x, y));
  else printf("%08x %08x %08x\n", x, certify32(mpfr_sin, NULL, x, 0), certify32(mpfr_cos, NULL, x, 0));
}

static uint32_t parse_binary32(char *text, char **rest) {
  while (isspace((unsigned char)*text)) ++text;
  char *kind = text + (*text == '+' || *text == '-');
  if (!strncmp(kind, "snan", 4)) {
    *rest = kind + 4;
    return UINT32_C(0x7f800001) | (text[0] == '-' ? UINT32_C(0x80000000) : 0);
  }
  const float value = strtof(text, rest);
  if (*rest == text) {
    fputs("Invalid binary32 operand\n", stderr);
    exit(2);
  }
  // The upstream pow corpus includes a hexadecimal C float literal suffix.
  if (kind[0] == '0' && (kind[1] == 'x' || kind[1] == 'X') && (**rest == 'f' || **rest == 'F')) ++*rest;
  return bits32(value);
}

static int shaped32_corpus(binary g, const char *path, int full) {
  FILE *source = fopen(path, "r");
  if (!source) { perror(path); return 2; }
  char line[256];
  size_t cases = 0;
  while (fgets(line, sizeof line, source)) {
    char *start = line, *rest;
    while (isspace((unsigned char)*start)) ++start;
    if (!*start || *start == '#') continue;
    const size_t index = cases++;
    if (!full && index >= 128 && index % 1021 != 0) continue;
    const uint32_t x = parse_binary32(start, &rest);
    while (isspace((unsigned char)*rest)) ++rest;
    if (*rest != ',') { fputs("Expected comma in binary32 corpus\n", stderr); return 2; }
    const uint32_t y = parse_binary32(rest + 1, &rest);
    while (isspace((unsigned char)*rest)) ++rest;
    if (*rest && *rest != '#') { fputs("Unexpected data after binary32 pair\n", stderr); return 2; }
    if (full && g == mpfr_hypot) {
      const uint32_t sign = UINT32_C(0x80000000);
      for (int swap = 0; swap < 2; ++swap)
        for (int first_sign = 0; first_sign < 2; ++first_sign)
          for (int second_sign = 0; second_sign < 2; ++second_sign)
            shaped32_case(g, (swap ? y : x) ^ (sign * first_sign),
                           (swap ? x : y) ^ (sign * second_sign));
    } else shaped32_case(g, x, y);
  }
  if (!cases || ferror(source) || fclose(source)) return 2;
  return 0;
}

static int shaped32(const char *name, const char *path, int full) {
  const binary g = !strcmp(name, "atan2") ? mpfr_atan2 : !strcmp(name, "atan2pi") ? mpfr_atan2pi :
                   !strcmp(name, "hypot") ? mpfr_hypot : !strcmp(name, "pow") ? mpfr_pow :
                   !strcmp(name, "compound") ? compound : NULL;
  if (!g && strcmp(name, "sincos")) return 2;
  mpfr_inits2(24, a, b, (mpfr_ptr)0);
  mpfr_init2(c, 192);
  mpfr_inits2(256, lo, hi, (mpfr_ptr)0);
  const uint32_t edges[] = {0,0x80000000,1,0x80000001,
    0x00800000,0x80800000,0x3f800000,0xbf800000,0x40000000,0xc0000000,
    0x3f000000,0xbf000000,0x7f800000,0xff800000,0x7fc00001,0x7f800001};
  for (size_t i = 0; i < sizeof edges / sizeof *edges; ++i)
    for (size_t j = 0; j < (g ? sizeof edges / sizeof *edges : 1); ++j)
      shaped32_case(g, edges[i], edges[j]);
  if (g && shaped32_corpus(g, path, full)) return 2;
  for (int i = 0; i < 4096; ++i) {
    const uint32_t x = next(), y = next();
    shaped32_case(g, x, y);
  }
  mpfr_clears(a,b,c,lo,hi,(mpfr_ptr)0);
  mpfr_free_cache();
  return ferror(stdout) ? 2 : 0;
}

static void scalar(const char *name, unary f, uint32_t u) {
  if (f == mpfr_rec_sqrt && u == 0x80000000) {
    printf("%s %08x ff800000\n", name, u);
    return;
  }
  mpfr_set_flt(a, float32(u), MPFR_RNDN);
  const int inexact = f(lo, a, scalar_rounding);
  if (mpfr_number_p(lo) && !mpfr_zero_p(lo))
    mpfr_subnormalize(lo, inexact, scalar_rounding);
  printf("%s %08x %08x\n", name, u, bits32(mpfr_get_flt(lo, scalar_rounding)));
}
static void fma_case(int width, uint64_t x, uint64_t y, uint64_t z) {
  if (width == 32) {
    mpfr_set_flt(a, float32(x), MPFR_RNDN);
    mpfr_set_flt(b, float32(y), MPFR_RNDN);
    mpfr_set_flt(c, float32(z), MPFR_RNDN);
  } else {
    mpfr_set_d(a, float64(x), MPFR_RNDN);
    mpfr_set_d(b, float64(y), MPFR_RNDN);
    mpfr_set_d(c, float64(z), MPFR_RNDN);
  }
  /* 4608 bits holds the entire finite binary64 product-plus-addend exactly. */
  int inexact = mpfr_fma(lo, a, b, c, MPFR_RNDN);
  if (inexact) { fputs("FMA oracle was inexact\n", stderr); exit(2); }
  uint64_t r = width == 32 ? bits32(mpfr_get_flt(lo, MPFR_RNDN))
                           : bits64(mpfr_get_d(lo, MPFR_RNDN));
  printf("cm_fma%d %016" PRIx64 " %016" PRIx64 " %016" PRIx64 " %016" PRIx64 "\n",
         width, x, y, z, r);
}
static void source_cases(const char *root, const char *path, const char *name, unary f) {
  char filename[4096];
  if (snprintf(filename, sizeof filename, "%s/%s", root, path) >= sizeof filename) exit(2);
  FILE *fp = fopen(filename, "rb");
  if (!fp) { perror(filename); exit(2); }
  if (fseek(fp, 0, SEEK_END)) exit(2);
  long size = ftell(fp);
  if (size < 0 || size > 1000000 || fseek(fp, 0, SEEK_SET)) exit(2);
  char *text = calloc((size_t)size + 1, 1);
  if (!text || fread(text, 1, size, fp) != (size_t)size || fclose(fp)) exit(2);
  unsigned count = 0;
  for (char *p = text; *p; ++p) {
    if (p[0] != '0' || (p[1] != 'x' && p[1] != 'X')) continue;
    char *end;
    float x = strtof(p, &end);
    int has_exp = 0;
    for (char *q = p; q < end; ++q) if (*q == 'p' || *q == 'P') has_exp = 1;
    if (!has_exp) continue;
    uint32_t u = bits32(x);
    for (int d = -1; d <= 1; ++d) {
      scalar(name, f, u + d); scalar(name, f, (u + d) ^ 0x80000000);
    }
    p = end - 1; ++count;
  }
  free(text);
  if (!count) { fputs("No upstream hexadecimal cases found\n", stderr); exit(2); }
}

static unary unary_function(const char *name) {
  static const struct { const char *name; unary call; } functions[] = {
    {"acos", mpfr_acos}, {"asin", mpfr_asin}, {"asinh", mpfr_asinh},
    {"atan", mpfr_atan}, {"atanh", mpfr_atanh}, {"cbrt", mpfr_cbrt}, {"cos", mpfr_cos},
    {"cosh", mpfr_cosh}, {"exp", mpfr_exp}, {"exp2", mpfr_exp2},
    {"expm1", mpfr_expm1}, {"log", mpfr_log}, {"log1p", mpfr_log1p}, {"log10", mpfr_log10},
    {"log2", mpfr_log2}, {"rsqrt", mpfr_rec_sqrt}, {"sin", mpfr_sin}, {"sinh", mpfr_sinh},
    {"sqrt", mpfr_sqrt}, {"tan", mpfr_tan}, {"tanh", mpfr_tanh},
    {"acosh", mpfr_acosh}, {"erf", mpfr_erf}, {"erfc", mpfr_erfc},
    {"exp10", mpfr_exp10}, {"exp2m1", mpfr_exp2m1}, {"exp10m1", mpfr_exp10m1},
    {"log2p1", mpfr_log2p1}, {"log10p1", mpfr_log10p1},
    {"sinpi", mpfr_sinpi}, {"cospi", mpfr_cospi}, {"tanpi", mpfr_tanpi},
    {"asinpi", mpfr_asinpi}, {"acospi", mpfr_acospi}, {"atanpi", mpfr_atanpi},
    {"lgamma", log_abs_gamma}, {"tgamma", mpfr_gamma},
  };
  for (size_t i = 0; i < sizeof functions / sizeof *functions; ++i)
    if (!strcmp(name, functions[i].name)) return functions[i].call;
  return NULL;
}

static int set_rounding(const char *name) {
  if (!strcmp(name, "nearest_even")) scalar_rounding = MPFR_RNDN;
  else if (!strcmp(name, "downward")) scalar_rounding = MPFR_RNDD;
  else if (!strcmp(name, "upward")) scalar_rounding = MPFR_RNDU;
  else if (!strcmp(name, "toward_zero")) scalar_rounding = MPFR_RNDZ;
  else return 2;
  return 0;
}

int main(int argc, char **argv) {
  if (argc == 4 && !strcmp(argv[1], "--short-unary")) return short_unary_vectors(argv[2], unary_function(argv[3]));
  if (argc == 4 && !strcmp(argv[1], "--short-binary")) {
    const binary operation = !strcmp(argv[3], "hypot") ? mpfr_hypot :
      !strcmp(argv[3], "pow") ? mpfr_pow : !strcmp(argv[3], "atan2") ? mpfr_atan2 :
      !strcmp(argv[3], "atan2pi") ? mpfr_atan2pi : !strcmp(argv[3], "compound") ? compound : NULL;
    if (operation == compound) mpfr_init2(c, 192);
    const int status = short_binary_vectors(argv[2], operation);
    if (operation == compound) mpfr_clear(c);
    return status;
  }
  if ((argc == 5 || argc == 6) && !strcmp(argv[1], "--shaped32")) {
    if (argc == 6 && set_rounding(argv[5])) return 2;
    return shaped32(argv[2], argv[3], !strcmp(argv[4], "full"));
  }
  if (argc == 3 && !strcmp(argv[1], "--atan2")) return binary64_vectors(mpfr_atan2, argv[2], 0);
  if (argc == 3 && !strcmp(argv[1], "--full-atan2")) return binary64_vectors(mpfr_atan2, argv[2], 1);
  if (argc == 3 && !strcmp(argv[1], "--atan2pi")) return binary64_vectors(mpfr_atan2pi, argv[2], 0);
  if (argc == 3 && !strcmp(argv[1], "--full-atan2pi")) return binary64_vectors(mpfr_atan2pi, argv[2], 1);
  if (argc == 3 && !strcmp(argv[1], "--hypot")) return binary64_vectors(mpfr_hypot, argv[2], 0);
  if (argc == 3 && !strcmp(argv[1], "--full-hypot")) return binary64_vectors(mpfr_hypot, argv[2], 1);
  if (argc == 3 && !strcmp(argv[1], "--pow")) return binary64_vectors(mpfr_pow, argv[2], 0);
  if (argc == 3 && !strcmp(argv[1], "--full-pow")) return binary64_vectors(mpfr_pow, argv[2], 1);
  if (argc == 4 && !strcmp(argv[1], "--unary64")) return unary64_vectors(argv[2], argv[3], 0, 1);
  if ((argc == 4 || argc == 5) && !strcmp(argv[1], "--full-unary64")) {
    if (argc == 5 && strcmp(argv[4], "--mirror")) return 2;
    return unary64_vectors(argv[2], argv[3], 1, argc == 5);
  }
  const int scalar_only = argc > 2 && !strcmp(argv[1], "--round-scalar");
  if (scalar_only) {
    if (set_rounding(argv[2])) return 2;
    argc -= 2;
    argv += 2;
  }
  if (argc < 5 || (argc - 2) % 3) return 2;
  /* Emulate binary32 directly. The lower exponent includes its subnormals.
     mpfr_subnormalize uses the operation's ternary result for gradual underflow. */
  const mpfr_exp_t original_emin = mpfr_get_emin(), original_emax = mpfr_get_emax();
  if (mpfr_set_emin(-148) || mpfr_set_emax(128)) return 2;
  mpfr_inits2(24, a, lo, (mpfr_ptr)0);
  const uint32_t edges[] = {0,1,2,0x7fffff,0x800000,0x800001,0x3f000000,
    0x3f7fffff,0x3f800000,0x3f800001,0x40000000,0x7f7fffff,0x7f800000,
    0x7fc00000,0x7f800001,0x42b17218,0xc2ce8ec0,0x30800000,0x33000000,0x39800000};
  for (int i = 2; i < argc; i += 3) {
    unary f = unary_function(argv[i+1]);
    if (!f) return 2;
    for (unsigned j = 0; j < sizeof edges/sizeof *edges; ++j)
      for (int d = -2; d <= 2; ++d) {
        scalar(argv[i], f, edges[j]+d);
        scalar(argv[i], f, (edges[j]+d)^0x80000000);
      }
    source_cases(argv[1], argv[i+2], argv[i], f);
    for (int j = 0; j < 4096; ++j) scalar(argv[i], f, next());
  }
  if (scalar_only) {
    mpfr_clears(a,lo,(mpfr_ptr)0);
    mpfr_free_cache();
    return ferror(stdout) ? 2 : 0;
  }
  /* A binary64 operand is exact at 53 bits. Only the result needs the
     full non-overlapping binary64 exponent span. */
  if (mpfr_set_emin(original_emin) || mpfr_set_emax(original_emax)) return 2;
  mpfr_set_prec(a, 53);
  mpfr_inits2(53, b, c, (mpfr_ptr)0);
  mpfr_set_prec(lo, 4608);
  const uint64_t edge64[] = {0, UINT64_C(0x8000000000000000),1,
    UINT64_C(0x8000000000000001),UINT64_C(0xfffffffffffff),UINT64_C(0x10000000000000),
    UINT64_C(0x3ff0000000000000),UINT64_C(0x3fe0000000000000),UINT64_C(0xbff0000000000000),
    UINT64_C(0x7fefffffffffffff),UINT64_C(0x7ff0000000000000),UINT64_C(0xfff0000000000000),
    UINT64_C(0x7ff8000000000001)};
  for (unsigned i=0; i<sizeof edge64/sizeof *edge64; ++i)
    for (unsigned j=0; j<sizeof edge64/sizeof *edge64; ++j)
      for (unsigned k=0; k<sizeof edge64/sizeof *edge64; ++k)
        fma_case(64, edge64[i], edge64[j], edge64[k]);
  /* Cancellation and overflow that distinguish fusion from multiply then add. */
  fma_case(64, 0x3ff0000000000001, 0x3feffffffffffffe, 0xbff0000000000000);
  fma_case(64, 0x7fefffffffffffff, 0x4000000000000000, 0xffefffffffffffff);
  fma_case(64, 0xbbbcae314558d732, 0x843d607d0e518063, 0x800000ba24d8f3ba);
  fma_case(64, 0x2af4b8a2ad5294f0, 0x14ef6dd2b62857c2, 0x000000248ff787f4);
  /* Zig/musl f32 midpoint control: a naive f64 intermediate double-rounds. */
  fma_case(32, 0x3f800001, 0x3fc00000, 0xa1800000);
  fma_case(32, 0x3f800001, 0x3f7ffffe, 0xbf800000);
  const uint32_t edge32[] = {0,0x80000000,1,0x80000001,0x7fffff,0x800000,
    0x3f800000,0x3f000000,0xbf800000,0x7f7fffff,0x7f800000,0xff800000,0x7fc00001};
  for (unsigned i=0; i<sizeof edge32/sizeof *edge32; ++i)
    for (unsigned j=0; j<sizeof edge32/sizeof *edge32; ++j)
      for (unsigned k=0; k<sizeof edge32/sizeof *edge32; ++k)
        fma_case(32, edge32[i], edge32[j], edge32[k]);
  for (int i=0; i<4096; ++i) {
    uint64_t x=next(), y=next(), z=next();
    fma_case(64,x,y,z); fma_case(32,(uint32_t)x,(uint32_t)y,(uint32_t)z);
  }
  mpfr_clears(a,b,c,lo,(mpfr_ptr)0);
  mpfr_free_cache();
  return ferror(stdout) ? 2 : 0;
}
