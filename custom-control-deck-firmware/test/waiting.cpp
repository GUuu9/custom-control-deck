#include <cassert>
#include <cstring>
#include <cstdint>
constexpr int TFT_WHITE=65535,TFT_BLACK=0;
uint32_t millis() { return 0; }
struct {
  int w, h, dots, lit, labels, size;
  int width() { return w; }
  int height() { return h; }
  void setTextColor(int,int) {}
  void setTextSize(int value) { size=value; }
  void drawString(const char *text,int x,int y,int font) {
    const char *expected[]={"Custom Control Deck","Waiting for","connection","USB  /  BLE"};
    assert(labels<4 && !strcmp(text,expected[labels]));
    assert(size==((labels==1 || labels==2)?2:1));
    assert(font==2 && x==w/2 && y>=8*size && y<h-8*size);
    labels++;
  }
  void fillCircle(int x,int y,int r,int color) {
    assert(x>=r && x+r<w && y>=r && y+r<h);
    dots++;
    if (color==0x77ba) lit++;
  }
} lcd;
#include "../src/waiting.h"

int main() {
  for (int i=0;i<2;i++) {
    lcd={i?240:320,i?320:240,0,0,0,1};
    waitingScreen();
    assert(lcd.labels==4 && lcd.dots==3 && lcd.lit==1);
    waitingDots(449);
    assert(lcd.dots==3);
    waitingDots(450);
    waitingDots(900);
    waitingDots(1350);
    assert(lcd.dots==12 && lcd.lit==4 && lcd.labels==4);
  }
}
