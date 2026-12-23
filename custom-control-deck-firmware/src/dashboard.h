#pragma once
#include "dashboardArt.h"
#include "clockFont.h"

// Type 11: flags, month/day/weekday, then three (metric, uint16 LE) slots.
uint8_t pcStatus[14]={};
bool validStatus(const uint8_t *b) {
  if (b[1]>31 || !(b[1]&12) || !b[2] || b[2]>12 || !b[3] || b[3]>31 || b[4]>6) return false;
  if (!b[5] && (b[1]&3)==3) return false;
  for (int i=5;i<14;i+=3) if (b[i]>8 || (i>5 && b[i] && !b[i-3])) return false;
  return true;
}
uint8_t theme=0;
uint16_t customPalette[7]={};
static_assert(sizeof art*2==52*72*10+14*20*11+38*38*10,"dashboard art");

uint16_t blend565(int alpha, uint16_t fg, uint16_t bg) {
  int rb=(((fg&0xf81f)*alpha+(bg&0xf81f)*(32-alpha))>>5)&0xf81f;
  return rb | ((((fg&0x7e0)*alpha+(bg&0x7e0)*(32-alpha))>>5)&0x7e0);
}

// Composite one scanline so a refresh never clears the screen between frames.
void paintDashboard(bool clockChanged, bool cpuChanged, bool ramChanged, bool full) {
  const auto *c=theme==3 ? customPalette : themes[theme];
  uint16_t row[panelLong];
  const Grid& g=layout.grid();
  const bool custom=mode==0 && pcStatus[0];
  int flags=custom ? pcStatus[1] : 12, header=flags&3;
  int count=custom ? (pcStatus[11]?3:pcStatus[8]?2:pcStatus[5]?1:0) : 2;
  int center=g.width/2, bar=g.width-((flags&8)?176:110);
  constexpr int fullThreeCardHeight=72+13+3*60+2*7;
  bool compact=count==3 && header!=3 && g.height<fullThreeCardHeight;
  int h=compact?46:60, gap=compact?5:7;
  int lead=header==3?0:72+(count?(compact?6:13):0);
  int top=mode==0 ? (240-lead-count*h-max(0,count-1)*gap)/2 : 78;
  int left=header==2?pcStatus[2]:header==1?(hours+11)%12+1:hours;
  int right=header==2?pcStatus[3]:minutes;
  int digits[]={left/10,left%10,right/10,right%10};
  lcd.startWrite();
  for (int line=0;line<g.height;line++) {
    int y=line-(g.height-240)/2;
    int gradient=line*239/(g.height-1);
    int pos=y-top-lead, card=pos/(h+gap), dy=pos%(h+gap);
    bool meter=mode==0 && pos>=0 && card<count && dy<h;
    bool clockRow=header!=3 && y>=top && y<top+72;
    bool ticks=mode==1 && y>=170 && y<184;
    if (!full && !((clockRow || ticks) && clockChanged) &&
        !(meter && (card ? ramChanged : cpuChanged))) continue;
    if (theme==3) {
      static constexpr uint8_t bayer[]={0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5};
      for (int x=0;x<4;x++) {
        int bias=(2*bayer[(line%4)*4+x]+1)*239;
        auto channel=[&](int shift,int mask) {
          int sum=((c[0]>>shift)&mask)*(239-gradient)+((c[1]>>shift)&mask)*gradient;
          return ((sum*32+bias)/(239*32))<<shift;
        };
        row[x]=channel(11,31)|channel(5,63)|channel(0,31);
      }
    } else {
      std::copy_n(strips+(theme*240+gradient)*4,4,row);
    }
    for (int x=4;x<g.width;x++) row[x]=row[x%4];
    auto span=[&](int x,int width,uint16_t color) { std::fill_n(row+x,width,color); };
    auto glyph=[&](int x,int line,int w,int offset,uint16_t color) {
      for (int i=0;i<w;i++) {
        int idx=offset+line*w+i;
        uint8_t byte=art[idx/2];
        int a=clockFont.active && w!=38 ? clockFont.alpha(idx) : (idx%2 ? byte&15 : byte>>4);
        if (a) row[x+i]=blend565((a*32+7)/15,color,row[x+i]);
      }
    };
    auto mark=[&](int id,int x,int dy,int scale,int bits) {
      if (dy<0 || dy>=5*scale) return;
      for (int i=0;i<bits;i++) if (marks[id][dy/scale]&(1<<i))
        span(x+(bits-1-i)*scale,scale,c[6]);
    };
    if (clockRow) {
      for (int i=0;i<4;i++) glyph(center-116+52*i+(i>=2?24:0),y-top,52,digits[i]*52*72,c[6]);
      if (header==2) mark(pcStatus[4],center-11,y-top-31,2,11);
      else if (header==1 && y-top>=31 && y-top<41) mark(hours<12?7:8,center-7,y-top-31,2,7);
      else if (clockFont.active) glyph(center-12,y-top,24,colonOffset,c[4]);
      else {
        int d=abs(abs(y-top-36)-14);
        if (d<=4) { int w=sqrtf(24-d*d); span(center-w,2*w+1,c[4]); }
      }
    }
    if (ticks) for (int i=0;i<24;i++) {
      if (i==hours || abs(y-177)<(i%6==0 ? 5 : 3)) span(center-117+i*10,4,i<=hours ? c[4] : c[3]);
    }
    if (meter) {
      int edge=max(0,14-min(dy,h-1-dy));
      int inset=14-int(sqrtf(196-edge*edge));
      span(14+inset,g.width-28-2*inset,c[2]);
      dy+=(60-h)/2;
      int index=5+3*card, id=custom?pcStatus[index]:card+1;
      int raw=custom?(pcStatus[index+1]+256*pcStatus[index+2]):(card?ram:cpu);
      bool network=id==5 || id==6, mega=network && raw>=1000;
      int v=min(999,raw-(mega?1000:0));
      int icon=id==4 && (flags&16)?8:id-1;
      uint16_t accent=c[4+card];
      if (dy>=11 && dy<49) glyph(28,dy-11,38,37440+3080+icon*1444,accent);
      if (raw==65535) {
        if (dy>=28 && dy<32) { span(g.width-62,10,accent); span(g.width-46,10,accent); }
      } else if ((flags&8) && dy>=20 && dy<40) {
        auto small=[&](int x,int n){ glyph(x,dy-20,14,37440+n*280,accent); };
        if (v>=100) small(g.width-86,v/100);
        if (v>=10) small(g.width-72,v/10%10);
        small(g.width-58,v%10);
        if (network || id==8) mark(id==8?11:mega?10:9,g.width-42,dy-23,3,3);
        else small(g.width-44,10);
      }
      if (raw!=65535 && (flags&4) && dy>=26 && dy<34) {
        int percent=min(100,network?(mega?v:0):v);
        int pad[]={3,1,1,0,0,1,1,3};
        int p=pad[dy-26];
        span(80+p,bar-2*p,c[3]);
        if (raw) span(80+p,max(8,bar*percent/100)-2*p,accent);
      }
    }
    lcd.pushImage(0,line,g.width,1,row);
  }
  lcd.endWrite();
}
