#pragma once
#include <Wire.h>

namespace Touch {
constexpr uint8_t address=0x38;
uint8_t rotation=0, applied=0;
bool ready=false;

void begin(Preferences &,bool) {
  ready=Wire.begin(CCD_SDA,CCD_SCL);
  if (!ready) Serial.println("I2C initialization failed");
}
void orient(uint8_t flags) { rotation=(CCD_TOUCH_ROTATION+flags)&3; }

TouchState read(uint16_t &x,uint16_t &y,uint8_t level) {
  if (!ready) return TouchState::unstable;
  if (applied!=level) {
    Wire.beginTransmission(address);
    Wire.write(0x80);
    Wire.write(70-level*10);
    if (Wire.endTransmission()==0) applied=level;
  }
  // Read contact count and the first point in a single I2C transaction.
  Wire.beginTransmission(address);
  Wire.write(0x02);
  if (Wire.endTransmission(false)!=0 || Wire.requestFrom(address,uint8_t(5))!=5)
    return TouchState::unstable;
  int count=Wire.read()&15;
  int xh=Wire.read(), xl=Wire.read(), yh=Wire.read(), yl=Wire.read();
  if (!count) return TouchState::released;
  if (count!=1) return TouchState::unstable;
  x=((xh&15)<<8)|xl;
  y=((yh&15)<<8)|yl;
  if (!rotateTouch(x,y,rotation,TFT_WIDTH,TFT_HEIGHT)) return TouchState::unstable;
  return TouchState::point;
}
bool contact(uint8_t level) {
  uint16_t x,y;
  return read(x,y,level)!=TouchState::released;
}
}
