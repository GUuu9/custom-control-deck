#pragma once

constexpr uint16_t waitingAccent=0x77ba;
void waitingDots(uint32_t now,bool force=false,int offset=66,uint16_t accent=waitingAccent,uint16_t dim=0x39e7) {
  static int previous=-1;
  int active=(now/450)%3;
  if (!force && active==previous) return;
  previous=active;
  for (int i=0;i<3;i++)
    lcd.fillCircle(lcd.width()/2+(i-1)*16,lcd.height()/2+offset,3,i==active?accent:dim);
}

void waitingScreen() {
  const int cx=lcd.width()/2, cy=lcd.height()/2;
  lcd.setTextColor(waitingAccent,TFT_BLACK);
  lcd.drawString("Custom Control Deck",cx,cy-61,2);
  lcd.setTextColor(TFT_WHITE,TFT_BLACK);
  lcd.setTextSize(2);
  lcd.drawString("Waiting for",cx,cy-26,2);
  lcd.drawString("connection",cx,cy+5,2);
  lcd.setTextSize(1);
  lcd.drawString("USB  /  BLE",cx,cy+34,2);
  waitingDots(millis(),true);
}
