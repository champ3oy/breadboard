#pragma once
#include <stdint.h>
#include <string.h>
#define PROGMEM
#define PGM_P const char *
#define PGM_VOID_P const void *
#define pgm_read_byte(p) (*(const uint8_t *)(p))
#define pgm_read_byte_near(p) pgm_read_byte(p)
#define pgm_read_word(p) (*(const uint16_t *)(p))
#define pgm_read_word_near(p) pgm_read_word(p)
#define pgm_read_dword(p) (*(const uint32_t *)(p))
#define pgm_read_float(p) (*(const float *)(p))
#define pgm_read_ptr(p) (*(void *const *)(p))
#define pgm_read_pointer(p) pgm_read_ptr(p)
#define memcpy_P memcpy
#define strcpy_P strcpy
#define strncpy_P strncpy
#define strcat_P strcat
#define strcmp_P strcmp
#define strncmp_P strncmp
#define strlen_P strlen
#define strstr_P strstr
#define sprintf_P sprintf
#define snprintf_P snprintf
