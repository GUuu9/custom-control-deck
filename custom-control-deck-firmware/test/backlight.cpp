#include <cassert>
#include <cstdint>
constexpr int TFT_BL=27, OUTPUT=1, HIGH=1;
bool timerReady=false, attached=false, fallback=false;
int duty=0;
int ledcSetup(int,int hz,int bits) {
  assert(!attached && hz==5000 && bits==8);
  return timerReady ? hz : 0;
}
void pinMode(int pin,int mode) { assert(pin==TFT_BL && mode==OUTPUT); }
void digitalWrite(int pin,int level) { fallback=pin==TFT_BL && level==HIGH; }
void ledcAttachPin(int pin,int) { assert(timerReady && pin==TFT_BL); attached=true; duty=0; }
void ledcWrite(int,int value) { assert(attached); duty=value; }
#include "../src/backlight.h"

int main() {
  applyBacklight(100);
  assert(fallback && !attached);
  timerReady=true;
  applyBacklight(100);
  assert(duty==255);
  applyBacklight(55);
  assert(duty==140);
  duty=0;
  applyBacklight(55);
  assert(duty==140);
  applyBacklight(10);
  assert(duty==26);
}
