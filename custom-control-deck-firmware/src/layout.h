#pragma once

struct Grid {
  int width,height,cols,side,pitch,left,top,gridHeight;
  constexpr int slot(int x,int y) const {
    return x<left || y<top || x>=left+cols*pitch || y>=top+gridHeight ||
      (x-left)%pitch>=side || (y-top)%pitch>=side ? -1 :
      (x-left)/pitch+cols*((y-top)/pitch);
  }
};
#ifdef TFT_WIDTH
constexpr int panelShort=TFT_WIDTH, panelLong=TFT_HEIGHT;
#else
constexpr int panelShort=240, panelLong=320; // Host tests.
#endif
static_assert(panelShort>=240 && panelLong>=320 && panelLong<=480 &&
              panelShort<=panelLong,"Unsupported panel geometry");
constexpr int pageRail=12, maxSide=panelShort;
struct ButtonProfile {
  int cols,rows,side;
  constexpr int count() const { return cols*rows; }
  constexpr bool fits(int w,int h) const {
    return cols>0 && rows>0 && side>=32 && side<=255 &&
      count()<=85 &&
      cols*(side+6)+2<=w-pageRail && rows*(side+6)+2<=h-20;
  }
};
#ifdef CCD_PANEL
constexpr int panelSize[]={CCD_PANEL};
static_assert(panelSize[0]==panelLong && panelSize[1]==panelShort,"LCD resolution differs from profile");
constexpr ButtonProfile wideButtons{CCD_LANDSCAPE}, tallButtons{CCD_PORTRAIT};
#elif defined(ARDUINO)
#error Missing button profile
#else
// Standalone host tests.
constexpr ButtonProfile wideButtons{3,2,96}, tallButtons{2,3,92};
#endif
static_assert(wideButtons.fits(panelLong,panelShort) && tallButtons.fits(panelShort,panelLong),
              "Button profile must fit both indicator rails and one-byte slot IDs");

struct Layout {
  uint8_t flags;
  constexpr bool vertical() const { return flags&4; }
  constexpr ButtonProfile profile() const { return flags&1 ? tallButtons : wideButtons; }
  Grid grid(bool multiple=false) const {
    bool tall=flags&1;
    int w=tall?panelShort:panelLong, h=tall?panelLong:panelShort;
    auto p=profile();
    int areaW=w-(multiple && vertical()?pageRail:0);
    int areaH=h-(multiple && !vertical()?20:0);
    int pitch=p.side+6, height=p.rows*pitch-6;
    return {w,h,p.cols,p.side,pitch,(areaW-p.cols*pitch+6)/2,(areaH-height)/2,height};
  }
  int travel() const { return vertical() ? grid(true).gridHeight+6 : grid().width; }
  constexpr int swipe(int dx,int dy) const {
    return vertical() ? horizontal(dy,dx) : horizontal(dx,dy);
  }
  static constexpr int horizontal(int x,int y) {
    return (x>=48 || x<=-48) && (x<0?-x:x)>2*(y<0?-y:y) ? (x<0?1:-1) : 0;
  }
};
static_assert(Layout{0}.swipe(-60,10)==1 && Layout{2}.swipe(60,10)==-1 &&
              Layout{5}.swipe(0,-60)==1 && Layout{7}.swipe(0,60)==-1 &&
              Layout{4}.swipe(60,50)==0,"swipe");

// A moving contact may have pressure but no valid coordinates. Once canceled,
// a tap cannot become valid again until the finger has lifted.
struct TapGuard {
  bool canceled=false, sampled=false, stable=false;
  uint32_t lastContact=0;

  void cancel(uint32_t now) {
    canceled=true;
    lastContact=now;
  }

  void sample(uint32_t now,int dx,int dy,bool sameButton) {
    if (!sameButton || dx*dx+dy*dy>100) canceled=true;
    if (sampled) stable=true;
    sampled=true;
    lastContact=now;
  }

  bool released(uint32_t now) const { return now-lastContact>=100; }
  bool canTap() const { return stable && !canceled; }
};

// 1/2 open directly, 3/4 retain the short-press step control.
constexpr bool openLevel(int kind, uint32_t held) {
  return kind>0 && kind<=4 && (kind<=2 || held>=480);
}
struct LevelTrack {
  int width,height;
  constexpr int left() const { return width/2; }
  constexpr int right() const { return width-24; }
  constexpr int top() const { return 56; }
  constexpr int bottom() const { return height-24; }
  constexpr bool hit(int x,int y) const {
    return x>=left()-20 && x<=right()+20 && y>=top()-16 && y<=bottom()+16;
  }
  constexpr int percent(int y,bool light) const {
    return y<=top() ? 100 : y>=bottom() ? (light?5:0) :
      (light?5:0)+((bottom()-y)*(light?95:100)+(bottom()-top())/2)/(bottom()-top());
  }
  constexpr int position(int value,bool light) const {
    return bottom()-((value-(light?5:0))*(bottom()-top())+(light?47:50))/(light?95:100);
  }
};
