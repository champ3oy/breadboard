// Not a sketch anyone runs. It uses the ordinary C and C++ functions that libraries lean on, so that the script made
// with it (server/web.ts) can answer for them. None of them reach files or the network: there are none.
#include <Arduino.h>
#include <cassert>
#include <cerrno>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <ctime>
#include <iostream>
#include <stdexcept>
#include <thread>
#include <sys/time.h>
#include <unistd.h>

void setup() {
  volatile int n = 1;
  assert(n);
  printf("%d", n); fprintf(stderr, "%d", n); puts("x"); fflush(stdout); std::cout << n << std::endl; perror("x");
  if (FILE *f = fopen("x", "r+")) { char b[8]; fread(b, 1, 8, f); fwrite(b, 1, 8, f); fseek(f, 0, SEEK_SET); fclose(f); }
  time_t t = time(nullptr); struct tm a = *localtime(&t), b = *gmtime(&t); mktime(&a); timegm(&b);
  char text[32]; strftime(text, sizeof text, "%c", &a); struct timeval v; gettimeofday(&v, nullptr);
  std::this_thread::sleep_for(std::chrono::microseconds(n)); (void)std::chrono::system_clock::now(); (void)std::chrono::steady_clock::now();
  if (getenv("x")) usleep(1);
  try { if (n > 1) throw std::runtime_error("x"); } catch (const std::exception &e) { puts(e.what()); }
  if (n > 2) abort();
  if (n > 3) exit(n);
}
void loop() { delay(1000); }
