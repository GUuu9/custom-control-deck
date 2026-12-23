#pragma once

// 255 requests the current PC level. An error reply never becomes a target.
struct LevelPanel {
  int slot=-1, value=-1;
  uint8_t request=0;
  bool tracking=false, contact=false, saving=false, waitLift=false;
  uint32_t last=0;
  bool light() const { return levelMode[slot]%2==0; }
  LevelTrack track() const { return {layout.grid().width,layout.grid().height}; }
  int previousY=-1;

  void paint(bool first=false) {
    const auto t=track();
    const int cx=t.left()/2, cy=t.height/2;
    const int x=t.left(), w=t.right()-x;
    const uint16_t ink=tileAccent==0 ? TFT_CYAN : tileAccent;
    lcd.setTextDatum(MC_DATUM);
    lcd.setTextColor(TFT_WHITE,TFT_BLACK);
    if (first) {
      lcd.fillScreen(TFT_BLACK);
      lcd.drawString(light()?"BRIGHTNESS":"VOLUME",cx,cy-42,2);
      lcd.drawString("100",x-24,t.top(),2);
      lcd.drawString(light()?"5":"0",x-24,t.bottom(),2);
      lcd.drawLine(t.width-32,16,t.width-16,32,TFT_WHITE);
      lcd.drawLine(t.width-32,32,t.width-16,16,TFT_WHITE);
      lcd.fillRoundRect(x,t.top()-8,w,t.bottom()-t.top()+17,8,0x4208);
    }
    lcd.setTextSize(2);
    lcd.setTextPadding(t.left()-4);
    lcd.drawString(value<0 ? String("--") : String(value)+"%",cx,cy,2);
    lcd.setTextSize(1);
    lcd.drawString(saving?"Applying...":value==-2?"Check Manager":value<0?"Reading...":"Slide up/down",cx,cy+40,2);
    lcd.setTextPadding(0);

    // Redraw only the band swept by the handle while dragging.
    int y=value<0 ? t.bottom()+4 : t.position(max(value,light()?5:0),light());
    int old=previousY<0 ? t.bottom()+4 : previousY;
    int lo=min(y,old)-3, hi=max(y,old)+3;
    lcd.fillRect(x,lo,w,y-lo,0x4208);
    if (value>=0) {
      lcd.fillRect(x,y,w,hi-y+1,ink);
      lcd.fillRoundRect(x+6,y-3,w-12,7,3,TFT_WHITE);
      lcd.drawFastHLine(x+12,y,w-24,TFT_BLACK);
    } else lcd.fillRect(x,y,w,hi-y+1,0x4208);
    previousY=y;
  }

  void send(uint8_t percent) {
    request=sequence++;
    uint8_t packet[]={16,uint8_t(slot+1),request,uint8_t(light()?2:1),percent};
    sendReply(packet,sizeof packet);
  }

  void show(int id,bool held) {
    *this=LevelPanel{};
    slot=id;
    waitLift=held;
    last=touched=millis();
    paint(true);
    send(255);
  }

  void reply(uint8_t *b) {
    if (slot<0 || b[1]!=slot+1 || b[2]!=request || tracking) return;
    value=b[3]<=100 ? b[3] : -2;
    saving=false;
    touched=millis();
    paint();
  }

  void update(TouchState state,int x,int y) {
    uint32_t now=millis();
    if (state!=TouchState::released) {
      last=touched=now;
      if (waitLift || state!=TouchState::point) return;
      if (!contact) {
        contact=true;
        if (x>=layout.grid().width-52 && y<52) { waitLift=true; return; }
        tracking=!saving && value!=-2 && track().hit(x,y);
      }
      if (tracking) {
        int next=track().percent(y,light());
        if (next!=value) { value=next; paint(); }
      }
    } else if (now-last>=100) {
      if ((waitLift && contact) || now-touched>=10000) {
        slot=-1;
        touched=now;
        draw();
        return;
      }
      waitLift=contact=false;
      if (tracking) {
        tracking=false;
        saving=true;
        paint();
        send(value);
      }
    }
  }
} levelPanel;
