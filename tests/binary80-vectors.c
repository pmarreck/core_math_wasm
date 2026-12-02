#include <ctype.h>
#include <float.h>
#include <inttypes.h>
#include <math.h>
#include <mpfr.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef union {
  long double value;
  struct { uint64_t mantissa; uint16_t sign_exponent; } bits;
} Binary80;

_Static_assert(LDBL_MANT_DIG == 64 && sizeof(Binary80) == 16, "requires x87 extended precision");
_Static_assert(__BYTE_ORDER__ == __ORDER_LITTLE_ENDIAN__, "requires little-endian x87");
typedef int (*Unary)(mpfr_ptr, mpfr_srcptr, mpfr_rnd_t);
typedef int (*Binary)(mpfr_ptr, mpfr_srcptr, mpfr_srcptr, mpfr_rnd_t);
static Unary unary;
static Binary binary;
static mpfr_t left, right, output;
static uint64_t state=0x1cd78caef69395adull;

static uint64_t next(void) {
  state ^= state << 13;
  state ^= state >> 7;
  state ^= state << 17;
  return state;
}

static int signaling(Binary80 x) {
  return (x.bits.sign_exponent & 0x7fff) == 0x7fff &&
    (x.bits.mantissa >> 62) == 2 && (x.bits.mantissa << 1);
}

static void emit(Binary80 x, Binary80 y) {
  mpfr_set_ld(left,x.value,MPFR_RNDN);
  int inexact=0;
  if ((binary == mpfr_hypot || binary == mpfr_pow) && (signaling(x) || signaling(y))) {
    mpfr_set_nan(output);
  } else if (binary) {
    mpfr_set_ld(right,y.value,MPFR_RNDN);
    inexact=binary(output,left,right,MPFR_RNDN);
  } else if (unary == mpfr_rec_sqrt && !x.bits.mantissa && x.bits.sign_exponent == 0x8000) {
    mpfr_set_inf(output, -1);
  } else {
    inexact=unary(output,left,MPFR_RNDN);
  }
  if (mpfr_number_p(output) && !mpfr_zero_p(output))
    mpfr_subnormalize(output,inexact,MPFR_RNDN);
  const Binary80 expected={.value=mpfr_get_ld(output,MPFR_RNDN)};
  printf("%04x%016" PRIx64,x.bits.sign_exponent,x.bits.mantissa);
  if (binary) printf(" %04x%016" PRIx64,y.bits.sign_exponent,y.bits.mantissa);
  printf(" %04x%016" PRIx64 "\n",expected.bits.sign_exponent,expected.bits.mantissa);
}

static Binary80 parse(char *input,char **end) {
  while (isspace((unsigned char)*input)) ++input;
  char *name=input+(*input=='+'||*input=='-');
  Binary80 bits={0};
  if (!strncmp(name,"snan",4) || !strncmp(name,"qnan",4)) {
    bits.bits.mantissa=(*name=='s' ? 0x8000000000000001ull : 0xc000000000000000ull);
    bits.bits.sign_exponent=(*input=='-' ? 0xffff : 0x7fff);
    *end=name+4;
  } else {
    bits.value=strtold(input,end);
    if (input==*end) { fprintf(stderr,"Invalid input: %s",input); exit(2); }
  }
  while (isspace((unsigned char)**end)) ++*end;
  return bits;
}

static Binary80 random_value(uint16_t field) {
  const uint64_t mantissa=(next()&0x7fffffffffffffffull) | ((uint64_t)((field&0x7fff)!=0)<<63);
  return (Binary80){.bits={mantissa,field}};
}

int main(int argc,char **argv) {
  if (argc!=4 || (strcmp(argv[2],"sample") && strcmp(argv[2],"full"))) return 2;
  if (!strcmp(argv[1],"rsqrt")) unary=mpfr_rec_sqrt;
  else if (!strcmp(argv[1],"sqrt")) unary=mpfr_sqrt;
  else if (!strcmp(argv[1],"cbrt")) unary=mpfr_cbrt;
  else if (!strcmp(argv[1],"exp")) unary=mpfr_exp;
  else if (!strcmp(argv[1],"exp2")) unary=mpfr_exp2;
  else if (!strcmp(argv[1],"log2")) unary=mpfr_log2;
  else if (!strcmp(argv[1],"hypot")) binary=mpfr_hypot;
  else if (!strcmp(argv[1],"atan2")) binary=mpfr_atan2;
  else if (!strcmp(argv[1],"pow")) binary=mpfr_pow;
  else return 2;
  const int full=!strcmp(argv[2],"full");
  FILE *f=fopen(argv[3],"r");
  if (!f) { perror(argv[3]); return 2; }
  if (mpfr_set_emin(-16444) || mpfr_set_emax(16384)) return 2;
  mpfr_inits2(64,left,right,output,(mpfr_ptr)0);
  const Binary80 zero={0};
  const int square_scale[]={-16444,-16442,-16384,-16382,-16380,-4096,-2,2,4096,16380,16382};
  const int cube_scale[]={-16443,-16440,-16383,-16380,-4095,-3,3,4095,16377,16380};
  const int *scale=unary == mpfr_rec_sqrt ? square_scale : cube_scale;
  const size_t scales=unary == mpfr_rec_sqrt ? sizeof square_scale/sizeof *square_scale : sizeof cube_scale/sizeof *cube_scale;
  const Binary80 edges[] = {
    {.bits = {0, 0}}, {.bits = {0, 0x8000}},
    {.bits = {1, 0}}, {.bits = {1, 0x8000}},
    {.bits = {0x7fffffffffffffffull, 0}}, {.bits = {0x8000000000000000ull, 1}},
    {.bits = {UINT64_MAX, 0x7ffe}}, {.bits = {0x8000000000000000ull, 0x7fff}},
    {.bits = {0x8000000000000000ull, 0xffff}},
    {.bits = {0x8000000000000001ull, 0x7fff}}, {.bits = {0x8000000000000001ull, 0xffff}},
    {.bits = {0xc000000000000000ull, 0x7fff}}, {.bits = {0xc000000000000000ull, 0xffff}},
    {.value=0.5L}, {.value=1.0L}, {.value=2.0L}, {.value=3.0L}, {.value=4.0L},
  };
  if (binary == mpfr_atan2)
    emit((Binary80){.bits={0xbffffffffffffffdull,0x3fc1}},
         (Binary80){.bits={0xfffffffffffffffaull,0x3ffe}});
  if (unary == mpfr_exp)
    emit((Binary80){.bits={0x817b5a2b7f375a7eull,0x3ffe}},zero);
  if (unary == mpfr_exp2)
    emit((Binary80){.bits={0xb8aa3b295c17f0bcull,0x3fbf}},zero);
  if (unary == mpfr_log2) {
    emit((Binary80){.bits={0x8000000000000001ull,0x3fff}},zero);
    emit((Binary80){.bits={0x80aa40aa4166dbedull,0x3ffe}},zero);
  }
  for (size_t i=0;i<sizeof edges/sizeof *edges;++i) {
    if (unary) emit(edges[i],zero);
    else for (size_t j=0;j<sizeof edges/sizeof *edges;++j) emit(edges[i],edges[j]);
  }
  char line[256];
  size_t rows=0, annotations=0;
  while (fgets(line,sizeof line,f)) {
    char *start=line,*end;
    while (isspace((unsigned char)*start)) ++start;
    if (!*start || *start=='#') continue;
    if (unary == mpfr_exp2 &&
        !strcmp(start,"in [0,1): if 0 < x < 1 is a worst-case, then k+x for 1 <= k < 16384 is a\n")) {
      ++annotations;
      continue;
    }
    const size_t index=rows++;
    Binary80 x=parse(start,&end), y=zero;
    if (binary) {
      if (*end!=',') { fprintf(stderr,"Missing comma at row %zu: %s",rows,end); return 2; }
      y=parse(end+1,&end);
    }
    if (*end && *end!='#') { fprintf(stderr,"Unexpected annotation at row %zu: %s",rows,end); return 2; }
    if (!full && index>=128 && index%1021) continue;
    emit(x,y);
    if ((unary == mpfr_rec_sqrt && x.value>=0.5L && x.value<2.0L) ||
        (unary == mpfr_cbrt && fabsl(x.value)>=1.0L && fabsl(x.value)<8.0L))
      for (size_t i=0;i<scales;++i)
        emit((Binary80){.value=ldexpl(x.value,scale[i])},zero);
  }
  if (!rows || ferror(f) || fclose(f)) return 2;
  if (unary == mpfr_exp2 && annotations != 1) return 2;
  const int random_count=full ? 131072 : 2048;
  if (unary) for (int i=0;i<random_count;++i) {
    uint64_t mantissa=next(), sign_exponent=next()&0xffff;
    if (i%2==0) sign_exponent &= 0x7fff;
    if (i%8==0) sign_exponent &= 0x8000;
    mantissa=(mantissa&0x7fffffffffffffffull)|((uint64_t)((sign_exponent&0x7fff)!=0)<<63);
    emit((Binary80){.bits={mantissa,sign_exponent}},zero);
  } else for (int i=0;i<random_count/4;++i) {
    const uint16_t a=next()&0x7fff, b=next()&0x7fff;
    const Binary80 x=random_value(a);
    emit(x,random_value(b));
    emit(x,random_value(a));
    emit(x,random_value(a<64 ? a+32 : a-32));
    const Binary80 tiny=random_value(0);
    emit(tiny,random_value(i%2 ? 0 : 1));
  }
  if (binary == mpfr_atan2) for (int i=0;i<random_count/4;++i) {
    const uint16_t gap=53+i%12, field=0x3fff+i%1024;
    const Binary80 y=random_value((field-gap) | (i%24<12 ? 0x8000 : 0));
    emit(y,random_value(field));
  }
  if (unary == mpfr_exp || unary == mpfr_exp2 || unary == mpfr_log2) for (int i=0;i<random_count/4;++i) {
    const uint16_t field=(16383-65+i%80) | (i%160<80 ? 0x8000 : 0);
    emit(random_value(field),zero);
  }
  mpfr_clears(left,right,output,(mpfr_ptr)0);
  mpfr_free_cache();
  return ferror(stdout) ? 2 : 0;
}
