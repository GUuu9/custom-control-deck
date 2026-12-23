#pragma once

constexpr uint8_t backlightChannel=0;
constexpr int backlightDuty(int percent) { return (percent*255+50)/100; }

void applyBacklight(uint8_t percent) {
  static bool attached=false;
  if (!attached) {
    if (!ledcSetup(backlightChannel,5000,8)) {
      // Keep the screen readable even when the PWM timer cannot start.
      pinMode(TFT_BL,OUTPUT);
      digitalWrite(TFT_BL,HIGH);
      return;
    }
    ledcAttachPin(TFT_BL,backlightChannel);
    attached=true;
  }
  ledcWrite(backlightChannel,backlightDuty(percent));
}
