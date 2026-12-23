#pragma once

#ifndef CCD_CAL_KEY
#define CCD_CAL_KEY touch
#endif
namespace Touch {
uint16_t cal[5];
constexpr uint16_t pressure(uint8_t level) {
  return level==1 ? 1000 : level==2 ? 800 : level==4 ? 450 : level==5 ? 350 : 600;
}
static_assert(pressure(1)>pressure(3) && pressure(3)==600 && pressure(5)<pressure(3),"touch sensitivity");

void begin(Preferences &prefs,bool ready) {
  pinMode(CCD_BOOT_PIN,INPUT_PULLUP);
  lcd.drawString("BOOT: recalibrate",12,124,2);
  delay(2000);
  lcd.fillScreen(TFT_BLACK);
  const char *key=CCD_STRING(CCD_CAL_KEY);
  if (digitalRead(CCD_BOOT_PIN)==LOW || !ready || prefs.getBytes(key,cal,sizeof cal)!=sizeof cal) {
    lcd.drawString("Tap each corner marker",55,100,2);
    Serial.println("Waiting for four calibration markers");
    lcd.calibrateTouch(cal,TFT_CYAN,TFT_BLACK,15);
    if (!ready || prefs.putBytes(key,cal,sizeof cal)!=sizeof cal)
      Serial.println("Calibration not saved");
  }
}

void orient(uint8_t flags) {
  // Always derive rotations from the original landscape calibration.
  uint16_t adjusted[5];
  std::copy_n(cal,5,adjusted);
  if (flags&1) {
    std::swap(adjusted[0],adjusted[2]);
    std::swap(adjusted[1],adjusted[3]);
    adjusted[4]=((cal[4]&1)^1)|((cal[4]&4)>>1)|(((cal[4]&2)<<1)^4);
  }
  if (flags&2) adjusted[4]^=6;
  lcd.setTouch(adjusted);
}

bool contact(uint8_t level) { return lcd.getTouchRawZ()>pressure(level); }
TouchState read(uint16_t &x,uint16_t &y,uint8_t level) {
  if (lcd.getTouch(&x,&y,pressure(level)) && x<lcd.width() && y<lcd.height()) return TouchState::point;
  return contact(level) ? TouchState::unstable : TouchState::released;
}
}
