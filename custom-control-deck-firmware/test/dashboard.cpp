#include <algorithm>
#include <cassert>
#include <cmath>
#include <cstdint>
#include <cstring>
#include "../src/layout.h"
#define PROGMEM
using std::min;
using std::max;
Layout layout{};
uint8_t mode=0,cpu=10,ram=100,hours=23,minutes=59;
struct {
  int lines;
  void startWrite() { lines=0; }
  void pushImage(int x,int y,int width,int height,uint16_t*) {
    assert(x==0 && y==lines++ && width==layout.grid().width && height==1);
  }
  void endWrite() { assert(lines==layout.grid().height); }
} lcd;
constexpr int capacity=18;
uint16_t buttonColor=0;
#include "../src/infoTile.h"

void testTiles() {
  for (int side : {80,100,maxSide-8}) for (int kind=1;kind<=9;kind++) {
    for (uint16_t value : {0,100,999,1999,65535}) {
      std::fill_n(readings,8,value);
      charging=value==100;
      bool visible=false;
      for (int y=0;y<side;y++) {
        uint16_t line[maxSide+2]={};
        line[0]=line[side+1]=0x1234;
        tileLine(kind,y,side,line+1);
        assert(line[0]==0x1234 && line[side+1]==0x1234);
        for (int x=1;x<=side;x++) if (line[x]) {
          assert(x>2 && x<side-1 && y>2 && y<side-2);
          visible=true;
        }
      }
      assert(visible);
    }
  }
}

int main() {
  buttonColor=0xffff;
  assert(pressedColor(buttonColor)<buttonColor && pressedColor(0)==0);
  buttonColor=0;
  assert(pressedColor(buttonColor)>buttonColor && pressedColor(0xffff)==0xffff);
  testTiles();
  uint8_t image[3200]={};
  image[0]=0x34;
  image[1]=0x12;
  for (int y=0;y<80;y++) {
    uint16_t original[80]={},custom[80]={};
    tileLine(9,y,80,original);
    tileLine(9,y,80,custom,image);
    for (int x=0;x<80;x++)
      assert(custom[x]==(y>=4 && y<42 && x>=21 && x<59 ? 0x1234 : original[x]));
  }
  paintDashboard(true,true,true,true);
  uint8_t packet[]={11,12,12,31,6,1,100,0,2,255,255,5,231,7};
  assert(validStatus(packet));
  packet[8]=0;
  assert(!validStatus(packet));
  packet[8]=9;
  assert(!validStatus(packet));
  for (int n=0;n<=3;n++) for (int flags=4;flags<32;flags++) {
    packet[1]=flags;
    for (int i=0;i<3;i++) packet[5+i*3]=i<n?4+i:0;
    if (!(flags&12) || (!n && (flags&3)==3)) { assert(!validStatus(packet)); continue; }
    assert(validStatus(packet));
    memcpy(pcStatus,packet,sizeof packet);
    for (layout.flags=0;layout.flags<2;layout.flags++) {
      theme=layout.flags?3:0;
      paintDashboard(true,true,true,true);
    }
  }
}
