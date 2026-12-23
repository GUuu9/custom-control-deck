#include <Arduino.h>
#include <algorithm>
#include <TFT_eSPI.h>
#include <Preferences.h>
#include "radio.h"
#ifdef CCD_SD_CS
#include <SD.h>
#endif

TFT_eSPI lcd;
#include "layout.h"
#include "iconStorage.h"
#include <esp_heap_caps.h>
constexpr int maxPages=3;
constexpr int baseSlots=wideButtons.count()>tallButtons.count()?wideButtons.count():tallButtons.count();
constexpr int capacity=maxPages*baseSlots;
static_assert(capacity<=255,"button ID must fit one byte");
Layout layout{0};
int perPage=layout.profile().count();
#include "hardware/touch.h"
#define CCD_LITERAL(x) #x
#define CCD_STRING(x) CCD_LITERAL(x)
#include CCD_STRING(hardware/CCD_TOUCH_DRIVER.h)
int page=0, pages=1;
bool layoutChanged=false;

void orient() {
  perPage=layout.profile().count();
  lcd.setRotation((1+layout.flags)%4);
  Touch::orient(layout.flags);
}

constexpr int iconSide=64, iconBytes=64*2+iconSide*iconSide*6/8;
static_assert(iconBytes==200*16,"icon packet count");
#include "pluginCanvas.h"
PluginCanvas canvas;
IconStorage<baseSlots,capacity,iconBytes> icons;
IconTransfer transfer;
static_assert(sizeof transfer.bytes==iconBytes,"icon staging size");
uint8_t sequence=0, mode=0, cpu=0, ram=0, hours=0, minutes=0;
uint32_t touched=0, received=0, timeoutMs=15000;
bool idle=false, live=false, sdReady=false, hasIcon[capacity]{};

uint16_t buttonColor=TFT_NAVY, backgroundColor=TFT_BLACK;

#include "infoTile.h"

// Compose one row at a time so a slide never needs two 320x240 frame buffers.

constexpr int slideMs=230;
int slideDirection=0, highlighted=-1;
uint32_t slideStart=0;

constexpr int slideDistance(int ms,int distance) {
  return ms>=slideMs ? distance :
    distance-(distance*(slideMs-ms)*(slideMs-ms)+slideMs*slideMs/2)/(slideMs*slideMs);
}
static_assert(slideDistance(0,320)==0 && slideDistance(slideMs/2,320)==240 &&
              slideDistance(slideMs,240)==240, "slide easing");

void fullButtonLine(int id, int y, uint16_t *line,int side) {
  static constexpr uint8_t corners[]={7,5,4,3,2,1,1,0,0,0};
  int edge=min(y,side-1-y);
  int inset=edge<10 ? corners[edge] : 0;
  const bool down=id==highlighted && !tile[id];
  std::fill_n(line,inset,backgroundColor);
  std::fill_n(line+inset,side-2*inset,down ? pressedColor(buttonColor) : buttonColor);
  std::fill_n(line+side-inset,inset,backgroundColor);
  if (tile[id]) {
    tileLine(tile[id],y,side,line,hasIcon[id] ? icons[id] : nullptr);
    return;
  }
  const int offset=(side-iconSide)/2;
  if (!hasIcon[id] || y<offset || y>=offset+iconSide) return;
  const uint8_t *p=icons[id]+128+(y-offset)*iconSide*3/4;
  auto pixel=[&](int index) {
    const uint8_t *color=icons[id]+2*index;
    // The icon includes its background, so tint both together.
    uint16_t rgb=color[0]|(color[1]<<8);
    return down ? pressedColor(rgb) : rgb;
  };
  for (int i=offset;i<offset+iconSide;i+=4,p+=3) {
    line[i]=pixel(p[0]>>2);
    line[i+1]=pixel(((p[0]&3)<<4)|(p[1]>>4));
    line[i+2]=pixel(((p[1]&15)<<2)|(p[2]>>6));
    line[i+3]=pixel(p[2]&63);
  }
}

void buttonLine(int id,int y,uint16_t *line,int side) {
  if (side>=80) return fullButtonLine(id,y,line,side);
  // Render at the minimum size that fits the clock, then sample pixel centers.
  uint16_t source[80];
  fullButtonLine(id,(2*y+1)*40/side,source,80);
  for (int x=0;x<side;x++) line[x]=source[(2*x+1)*40/side];
}

uint8_t levelMode[capacity]{};
void sendReply(uint8_t *data, size_t len);
void draw();
#include "level.h"

void drawButton(int id) {
  if (levelPanel.slot>=0) return;
  if (id/perPage!=page || slideDirection) return;
  const Grid& g=layout.grid(pages>1);
  uint16_t line[maxSide];
  int pos=id%perPage;
  lcd.startWrite();
  lcd.setAddrWindow(g.left+pos%g.cols*g.pitch,g.top+pos/g.cols*g.pitch,g.side,g.side);
  for (int y=0;y<g.side;y++) {
    buttonLine(id,y,line,g.side);
    lcd.pushPixels(line,g.side);
  }
  lcd.endWrite();
}

void highlightButton(int id) {
  if (highlighted==id) return;
  int previous=highlighted;
  highlighted=id;
  if (!live || idle) return;
  if (previous>=0) drawButton(previous);
  if (id>=0) drawButton(id);
}

void drawGrid(int distance) {
  const Grid& g=layout.grid(pages>1);
  // Leave the indicator stationary throughout a vertical swipe.
  const int width=g.width-(pages>1 && layout.vertical()?pageRail:0);
  uint16_t row[panelLong], line[maxSide];
  lcd.startWrite();
  lcd.setAddrWindow(0,g.top,width,g.gridHeight);
  for (int y=0;y<g.gridHeight;y++) {
    std::fill_n(row,width,backgroundColor);
    for (int n=0;n<=(distance!=0);n++) {
      int shift=(n*layout.travel()-distance)*slideDirection;
      int localY=y-(layout.vertical()?shift:0);
      if (localY<0 || localY>=g.gridHeight || localY%g.pitch>=g.side) continue;
      int first=(page+n*slideDirection)*perPage+(localY/g.pitch)*g.cols;
      for (int col=0;col<g.cols;col++) {
        int x=g.left+col*g.pitch+(layout.vertical()?0:shift);
        int left=max(0,x), right=min(width,x+g.side);
        if (left>=right) continue;
        buttonLine(first+col,localY%g.pitch,line,g.side);
        std::copy_n(line+(left-x),right-left,row+left);
      }
    }
    lcd.pushPixels(row,width);
  }
  lcd.endWrite();
}

void draw() {
  levelPanel.slot=-1;
  slideDirection=0;
  const Grid& g=layout.grid(pages>1);
  lcd.fillRect(0,0,g.width,g.top,backgroundColor);
  drawGrid(0);
  int bottom=g.top+g.gridHeight;
  lcd.fillRect(0,bottom,g.width,g.height-bottom,backgroundColor);
  int luma=2*(backgroundColor>>11)+3*((backgroundColor>>5)&63)+(backgroundColor&31);
  if (pages==1) return;
  const bool vertical=layout.vertical();
  if (vertical) lcd.fillRect(g.width-pageRail,0,pageRail,g.height,backgroundColor);
  for (int i=0;i<pages;i++) {
    const int length=i==page ? 28 : 14, thickness=i==page ? 4 : 2;
    const int offset=(2*i-pages+1)*14;
    const int x=vertical ? g.width-pageRail/2 : g.width/2+offset;
    const int y=vertical ? g.height/2+offset : g.height-10;
    const int w=vertical ? thickness : length, h=vertical ? length : thickness;
    lcd.fillRoundRect(x-w/2,y-h/2,w,h,thickness/2,luma>141 ? TFT_BLACK : TFT_WHITE);
  }
}



#include "waiting.h"
#include "backlight.h"

void dashboard();

uint8_t brightness=100, sensitivity=3;
static_assert(backlightDuty(10)==26 && backlightDuty(100)==255,"backlight range");

// The release packager checks this marker against the tag and board profile.
#define CCD_VERSION_MAJOR 0
#define CCD_VERSION_MINOR 1
#define CCD_VERSION_PATCH 0
constexpr char firmwareBuild[]="CCD-FW/1:" CCD_STRING(CCD_MODEL_ID) ":"
  CCD_STRING(CCD_VERSION_MAJOR) "." CCD_STRING(CCD_VERSION_MINOR) "." CCD_STRING(CCD_VERSION_PATCH) ";";

void setup() {
  Serial.setRxBufferSize(4096);
  Serial.begin(115200);
  Serial.println(firmwareBuild);
  lcd.init();
  lcd.setSwapBytes(true); // Manager icons and SD photos are little-endian RGB565.
  lcd.setRotation(1);
  Preferences prefs;
  bool ready=prefs.begin(settingsNamespace,false);
  if (ready) {
    uint8_t level=prefs.getUChar("sensitivity",3);
    if (level>=1 && level<=5) sensitivity=level;
    uint8_t saved=prefs.getUChar("brightness",100);
    if (saved>=10 && saved<=100) brightness=saved;
  }
  applyBacklight(brightness);
  lcd.fillScreen(TFT_BLACK);
  lcd.setTextColor(TFT_WHITE,TFT_BLACK);
  Serial.println("Custom Control Deck / display initialized");
  lcd.drawString(deckName,12,100,2);
  Touch::begin(prefs,ready);
  if (ready) {
    layout.flags=prefs.getUChar("layout",0)&7;
    String stored=prefs.getString("bleName","");
    // Replace only the former factory name, keeping user-assigned names.
    if (stored!="CrowDeck" && validName((const uint8_t*)stored.c_str(),stored.length())) broadcastName=stored;
    prefs.end();
  }
  orient();
  startRadio();
  icons.begin([](size_t size) -> uint8_t* {
    if (psramFound()) {
      auto external=static_cast<uint8_t*>(heap_caps_malloc(size,MALLOC_CAP_SPIRAM|MALLOC_CAP_8BIT));
      if (external) return external;
    }
    constexpr uint32_t caps=MALLOC_CAP_INTERNAL|MALLOC_CAP_8BIT;
    constexpr size_t reserve=2*fontBytes+32*1024;
    if (heap_caps_get_free_size(caps)<reserve+size+64 ||
        heap_caps_get_largest_free_block(caps)<size+fontBytes+64) return nullptr;
    return static_cast<uint8_t*>(heap_caps_malloc(size,caps));
  });
  Serial.printf("Icon slots: %d/%d, free heap: %u\n",icons.available,capacity,ESP.getFreeHeap());
  Serial.println("Custom Control Deck / BLE & USB Serial ready");
  touched=millis();
  dashboard();
}

bool canvasReady() {
  return mode==3 && canvas.active && canvas.portrait==bool(layout.flags&1);
}

void dashboard() {
  const Grid& g=layout.grid();
  if (live && mode>=3) {
    const auto *c=theme==3 ? customPalette : themes[theme];
    if (!canvasReady()) {
      lcd.fillScreen(c[0]);
      lcd.setTextDatum(MC_DATUM);
      lcd.setTextColor(c[6],c[0]);
      lcd.drawString(mode==5 ? "Unable to load" : "Loading",g.width/2,g.height/2,2);
      if (mode!=5) waitingDots(millis(),true,24,c[4],c[3]);
      return;
    }
    const uint16_t palette[]={c[0],c[2],c[4],c[6]};
    const int w=canvas.portrait?120:160, h=canvas.portrait?160:120;
    uint16_t row[panelLong];
    lcd.startWrite();
    for (int y=0;y<g.height;y++) {
      for (int x=0;x<g.width;x++) {
        int i=(y*h/g.height)*w+x*w/g.width;
        row[x]=palette[(canvas.active[i/4]>>((i%4)*2))&3];
      }
      lcd.pushImage(0,y,g.width,1,row);
    }
    lcd.endWrite();
    return;
  }
  if (live && mode!=2) { paintDashboard(true,true,true,true); return; }
  lcd.fillScreen(TFT_BLACK);
  lcd.setTextDatum(MC_DATUM);
  lcd.setTextColor(TFT_WHITE,TFT_BLACK);
  if (!live) {
    waitingScreen();
    return;
  }
  if (mode==2) {
#ifdef CCD_SD_CS
    if (!sdReady) {
      SPIClass* bus = &SPI;
      bus->begin(CCD_SD_SCK,CCD_SD_MISO,CCD_SD_MOSI,CCD_SD_CS);
      sdReady=SD.begin(CCD_SD_CS,*bus);
    }
    const char *path=(layout.flags&1) ? "/custom-control-deck-p.rgb" : "/custom-control-deck.rgb";
    File image=sdReady ? SD.open(path) : File();
    if (sdReady && !image) image=SD.open((layout.flags&1) ? "/crowdeck-p.rgb" : "/crowdeck.rgb");
    if (image && image.size()==320*240*2) {
      int width=(layout.flags&1)?240:320, height=(layout.flags&1)?320:240;
      uint16_t row[320];
      for (int y=0;y<height;y++) {
        if (image.read((uint8_t*)row,width*2)!=width*2) break;
        lcd.pushImage((g.width-width)/2,y+(g.height-height)/2,width,1,row);
        if (y==height-1) return;
      }
      lcd.fillScreen(TFT_BLACK);
    }
    lcd.drawString("Check SD card",g.width/2,g.height/2-12,2);
    lcd.drawString(path,g.width/2,g.height/2+12,2);
#else
    lcd.drawString("SD not configured",g.width/2,g.height/2,2);
#endif
  }
}

void sendReply(uint8_t *data, size_t len) {
  if (serialLink.load()) sendSerialPacket(data,len);
  if (secure) {
    buttons->setValue(data,len);
    buttons->notify();
  }
}

void setOrientation(uint8_t flags) {
  layout.flags=flags;
  layoutChanged=true;
  slideDirection=0;
  orient();
  Preferences prefs;
  if (prefs.begin(settingsNamespace,false)) {
    prefs.putUChar("layout",layout.flags);
    prefs.end();
  }
}

void receive(Packet &p) {
  auto b=p.bytes;
  if (live && mode>=3 && b[0]==19 && p.length>=3) {
    received=millis();
    if (p.length==20) {
      canvas.append(b[1],b[2]+256*b[3],b+4);
      return;
    }
    bool ok=false;
    if (p.length==4 && b[2]==0 && b[3]<=1) ok=canvas.begin(b[1],b[3]);
    else if (p.length==8 && b[2]==1 && (b[3]&1)==(layout.flags&1)) {
      uint32_t hash;
      memcpy(&hash,b+4,4);
      ok=canvas.commit(b[1],hash,b[3]);
      if (ok && idle && mode==3) dashboard();
    } else return;
    uint8_t reply[]={19,b[1],b[2],uint8_t(ok)};
    sendReply(reply,sizeof reply);
    return;
  }
  if (live && b[0]==20 && p.length==2) {
    uint8_t reply[]={20,b[1],CCD_MODEL_ID,CCD_VERSION_MAJOR,CCD_VERSION_MINOR,CCD_VERSION_PATCH};
    sendReply(reply,sizeof reply);
    return;
  }
  if (live && b[0]==18 && p.length==2) {
    uint8_t reply[]={18,b[1],uint8_t(icons.available)};
    sendReply(reply,sizeof reply);
    return;
  }
  // [18, kind, zero-based offset, 1..16 values, sequence]. Legacy boards
  // used a single 18-slot map with an optional trailing sequence.
  const bool chunk=b[0]==18 && p.length>=5 && p.length<=20;
  const bool legacyMap=(b[0]==13 || b[0]==16) && (p.length==19 || p.length==20);
  if (live && (chunk || legacyMap)) {
    const int kind=chunk?b[1]:b[0], offset=chunk?b[2]:0;
    const int count=chunk?p.length-4:18;
    const auto values=b+(chunk?3:1);
    if ((kind!=13 && kind!=16) || offset+count>icons.available) return;
    for (int i=0;i<count;i++) if (values[i]>(kind==13?9:4)) return;
    for (int i=0;i<count;i++) {
      int slot=offset+i;
      if (kind==16) {
        if (levelPanel.slot==slot && levelMode[slot]!=values[i]) draw();
        levelMode[slot]=values[i];
      } else if (tile[slot]!=values[i]) {
        tile[slot]=values[i];
        if (!idle) drawButton(slot);
      }
    }
    if (chunk || p.length==20) sendReply(b,p.length);
    return;
  }
  if (live && b[0]==17 && p.length==4) {
    levelPanel.reply(b);
    return;
  }
  if (live && b[0]==6 && p.length>=2 && p.length<=20) {
    received=millis();
    uint8_t reply[20]={6,b[1]};
    // Zero denotes the 19-byte product name in an 18-byte name field.
    bool ok=p.length==2 || saveName(b+2,p.length-2);
    size_t len=ok ? (broadcastName==deckName ? 1 : broadcastName.length()) : 0;
    if (ok && broadcastName!=deckName) memcpy(reply+2,broadcastName.c_str(),len);
    sendReply(reply,2+len);
    return;
  }
  if ((p.length==5 || (p.length==9 && !b[4])) && b[0]==5 && b[1]<icons.available && b[4]<=1 && live) {
    received=millis();
    int id=b[1];
    // Legacy Managers verify all 18 slots without sending a page count.
    if (id>=pages*perPage) {
      if (perPage!=6 || (id/perPage+1)*perPage>icons.available) return;
      pages=id/perPage+1;
      if (!idle && !slideDirection) draw();
    }
    if (b[4]) {
      if (transfer.slot==id) transfer.slot=-1;
      if (hasIcon[id]) {
        hasIcon[id]=false;
        if (!idle) drawButton(id);
      }
    } else if (p.length==9) {
      uint32_t expected;
      memcpy(&expected,b+5,4);
      if (transfer.commit(id,icons[id],&expected)) {
        hasIcon[id]=true;
        if (!idle) drawButton(id);
      }
    }
    uint8_t reply[13]={5,b[1],b[2],b[3],uint8_t(hasIcon[id])};
    reply[5]=iconSide;
    reply[6]=1; // supports custom clock fonts
    reply[7]=0xf0 | (clockFont.active ? 1 : 0); // staged icons, profiles, canvas, version, font active
#ifdef CCD_MODEL_ID
    static_assert(CCD_MODEL_ID>0 && CCD_MODEL_ID<256,"Model ID must fit the reserved byte");
    reply[8]=CCD_MODEL_ID;
#endif
    uint32_t image=hasIcon[id] ? fingerprint(icons[id],iconBytes) : 0;
    memcpy(reply+9,&image,4);
    sendReply(reply,sizeof reply);
    return;
  }
  if (live && b[0]==15 && (p.length==2 || p.length==6 || p.length==7)) {
    // The Manager confirms the compiled profile; it cannot override the geometry.
    const uint8_t flags=p.length==7 ? b[2] : layout.flags;
    const auto profile=Layout{flags}.profile();
    if (flags>7 || !b[1] || b[1]>maxPages || b[1]*profile.count()>icons.available) return;
    if (p.length==7) {
      if (b[3]!=profile.cols || b[4]!=profile.rows || b[5]!=profile.side) return;
    } else if (p.length==6 && (b[2]!=wideButtons.cols || b[3]!=wideButtons.rows || b[4]!=100)) return;
    if (p.length!=2) sendReply(b,p.length);
    if (pages==b[1] && flags==layout.flags) return;
    const bool rotated=flags!=layout.flags;
    if (rotated) setOrientation(flags);
    pages=b[1];
    page=min(page,pages-1);
    slideDirection=0;
    layoutChanged=true;
    std::fill(hasIcon+pages*perPage,hasIcon+capacity,false);
    std::fill(tile+pages*perPage,tile+capacity,0);
    if (!idle) draw();
    else if (rotated) dashboard();
    return;
  }
  if (live && p.length==20 && b[0]==14 && b[1]<=1) {
    uint16_t accent=b[18]|(b[19]<<8);
    bool changed[8];
    for (int i=0;i<8;i++) {
      uint16_t value=b[2+i*2]|(b[3+i*2]<<8);
      changed[i]=readings[i]!=value || accent!=tileAccent || (i==3 && charging!=bool(b[1]));
      readings[i]=value;
    }
    tileAccent=accent;
    charging=b[1];
    if (!idle) for (int i=page*perPage;i<(page+1)*perPage;i++)
      if (tile[i] && tile[i]<=8 && changed[tile[i]-1]) drawButton(i);
    return;
  }
  if (live && p.length==3 && b[0]==12) {
    if (b[1]<10 || b[1]>100 || b[2]<1 || b[2]>5) return;
    if (brightness!=b[1] || ledcRead(backlightChannel)==0) applyBacklight(b[1]);
    if (brightness==b[1] && sensitivity==b[2]) return;
    Preferences prefs;
    if (prefs.begin(settingsNamespace,false)) {
      if (brightness!=b[1] && !prefs.putUChar("brightness",b[1])) Serial.println("Brightness not saved");
      if (sensitivity!=b[2] && !prefs.putUChar("sensitivity",b[2])) Serial.println("Sensitivity not saved");
      prefs.end();
    } else Serial.println("Display storage unavailable");
    sensitivity=b[2];
    brightness=b[1];
    return;
  }
  if (live && p.length==sizeof pcStatus && b[0]==11 && validStatus(b)) {
    if (memcmp(pcStatus,b,sizeof pcStatus)) {
      bool full=!pcStatus[0] || (pcStatus[1]&3)!=(b[1]&3) ||
        !pcStatus[5]!=!b[5] || !pcStatus[8]!=!b[8] || !pcStatus[11]!=!b[11];
      bool dateChanged=(b[1]&3)==2 && memcmp(pcStatus+2,b+2,3);
      memcpy(pcStatus,b,sizeof pcStatus);
      if (idle && mode==0) paintDashboard(dateChanged,true,true,full);
    }
    return;
  }
  if (live && p.length==19 && b[0]==10) {
    received=millis();
    clockFont.append(b[1]|(b[2]<<8),b+3);
    return;
  }
  if (live && p.length==7 && b[0]==9 && b[2]<=2) {
    received=millis();
    uint32_t hash;
    memcpy(&hash,b+3,4);
    uint8_t reply[]={9,b[1],0};
    bool redraw=false;
    if (b[2]==0) {
      redraw=bool(clockFont.active);
      clockFont.active.reset();
      clockFont.pending.reset();
      reply[2]=2;
    } else if (clockFont.active && clockFont.hash==hash) {
      reply[2]=2;
    } else if (b[2]==1) {
      reply[2]=clockFont.begin() ? 1 : 3;
    } else if (clockFont.pending && clockFont.next==fontParts &&
               fingerprint(clockFont.pending.get(),fontBytes)==hash) {
      clockFont.active=std::move(clockFont.pending);
      clockFont.hash=hash;
      reply[2]=2;
      redraw=true;
    }
    sendReply(reply,sizeof reply);
    if (redraw && idle && mode!=2) dashboard();
    if (redraw && !idle) for (int i=0;i<capacity;i++) if (tile[i]) drawButton(i);
    return;
  }
  if (p.length==2 && b[0]==8 && b[1]<8 && live) {
    if (layout.flags==b[1]) return;
    if (pages*Layout{b[1]}.profile().count()>icons.available) return;
    setOrientation(b[1]);
    if (idle) dashboard(); else draw();
    return;
  }
  if (b[0]==4 && (p.length==7 || (p.length==8 && b[7]<3) || (p.length==20 && b[7]==3))) {
    uint8_t nextTheme=p.length==7 ? 0 : b[7];
    bool changed=theme!=nextTheme;
    if (nextTheme==3) {
      for (int i=0;i<7;i++) {
        int offset=i==6 ? 3 : 8+2*i;
        uint16_t value=b[offset]|(b[offset+1]<<8);
        if (customPalette[i]!=value) changed=true;
        customPalette[i]=value;
      }
    }
    if (changed) {
      theme=nextTheme;
      if (live && idle && mode!=2) dashboard();
    }
    uint16_t fill=b[1]|(b[2]<<8), bg=b[5]|(b[6]<<8);
    if (fill==buttonColor && bg==backgroundColor) return;
    buttonColor=fill; backgroundColor=bg;
    if (live && !idle && !slideDirection) draw();
    return;
  }
  if (live && b[0]==7 && p.length>=3 && b[1]<icons.available) {
    if (!transfer.append(b,p.length)) return;
    received=millis();
    if (transfer.legacy && transfer.next==200 && transfer.commit(b[1],icons[b[1]],nullptr)) {
      hasIcon[b[1]]=true;
      if (!idle) drawButton(b[1]);
    }
    return;
  }
  if (p.length!=7 || b[0]!=1 || b[1]>100 || b[2]>100 || b[3]>23 || b[4]>59 ||
      b[5]>5 || b[6]<5 || b[6]>120) return;
  if (!live || (mode>=3 && b[5]<3)) canvas=PluginCanvas{};
  bool modeChanged=mode!=b[5], timeChanged=hours!=b[3] || minutes!=b[4];
  bool cpuChanged=cpu!=b[1], ramChanged=ram!=b[2];
  cpu=b[1]; ram=b[2]; hours=b[3]; minutes=b[4]; mode=b[5]; timeoutMs=b[6]*1000UL;
  received=millis();
  if (!live) {
    transfer.slot=-1;
    memset(levelMode,0,sizeof levelMode);
    memset(tile,0,sizeof tile);
    memset(readings,0xff,sizeof readings);
    if (secure && !serialLink.load()) verifyCode=-1;
    pcStatus[0]=0; pages=1; page=0; live=true; idle=false; touched=received; draw(); }
  else if (!idle && timeChanged) {
    for (int i=0;i<capacity;i++) if (tile[i]==9) drawButton(i);
  }
  else if (idle && modeChanged) dashboard();
  else if (idle && mode<2 && (timeChanged || (mode==0 && !pcStatus[0] && (cpuChanged || ramChanged))))
    paintDashboard(timeChanged,cpuChanged,ramChanged,false);
}

void loop() {
  static bool pressed=false, waking=false, interacting=false;
  static uint8_t gestureFrame=0;
  static TapGuard tap;
  static uint32_t began=0;
  static int startX=0, startY=0, dx=0, dy=0;
  static unsigned session=0;
  static int displayed=-2;
  if (session!=generation.load()) {
    highlightButton(-1);
    pressed=false;
    tap=TapGuard{};
    session=generation.load();
    Serial.println("Custom Control Deck / disconnected");
    if (!serialLink.load()) {
      live=false; idle=false; sequence=0; transfer.slot=-1; displayed=-2;
      icons.clear();
      memset(hasIcon,0,sizeof hasIcon);
      dashboard();
    }
  }
  if (restartAds.exchange(false)) BLEDevice::startAdvertising();
  pollSerial();
  Packet packet;
  while (xQueueReceive(inbox,&packet,0)==pdTRUE) if (secure || serialLink.load()) receive(packet);
  if (live && (!(secure || serialLink.load()) || millis()-received>6500)) {
    live=false; idle=true; serialLink=false; displayed=-2; dashboard();
  }
  if (!live) levelPanel.slot=-1;
  if (!live || layoutChanged) highlightButton(-1);
  if (layoutChanged) { if (pressed) waking=true; layoutChanged=false; }
  int code=pin.load();
  bool pairing=code>=0;
  if (!pairing && secure && !live) code=verifyCode.load();
  if (code>=0) {
    int key=code+(pairing?1000000:0);
    if (key!=displayed) {
      displayed=key;
      lcd.fillScreen(TFT_BLACK);
      lcd.setTextColor(TFT_WHITE,TFT_BLACK);
      lcd.setTextDatum(MC_DATUM);
      lcd.drawString(pairing?"Bluetooth PIN":"Verify in Custom Control Deck",lcd.width()/2,lcd.height()/2-55,2);
      char digits[7];
      snprintf(digits,sizeof digits,"%06d",code);
      lcd.setTextSize(3); lcd.drawString(digits,lcd.width()/2,lcd.height()/2+15,2); lcd.setTextSize(1);
    }
    delay(15); return;
  }
  if (displayed>=0 && !live) dashboard();
  displayed=-2;
  if (!live) {
    waitingDots(millis());
    clockFont.pending.reset();
    if (canvas.active || canvas.staging) canvas=PluginCanvas{};
    pressed=false;
    tap=TapGuard{};
    slideDirection=0;
    delay(15);
    return;
  }
  if (slideDirection) {
    // Return to the radio queues between frames, and consume touches during motion.
    if (Touch::contact(sensitivity)) {
      touched=millis();
      tap.cancel(touched);
    }
    uint32_t elapsed=millis()-slideStart;
    if (elapsed>=slideMs) {
      page+=slideDirection;
      draw();
    } else {
      drawGrid(slideDistance(elapsed,layout.travel()));
    }
    delay(1);
    return;
  }
  if (levelPanel.slot>=0) {
    uint16_t x=0,y=0;
    auto state=Touch::read(x,y,sensitivity);
    levelPanel.update(state,x,y);
    delay(8);
    return;
  }
  if (idle && (mode==4 || (mode==3 && !canvasReady()))) {
    const auto *c=theme==3 ? customPalette : themes[theme];
    waitingDots(millis(),false,24,c[4],c[3]);
  }
  if (!idle && !pressed && millis()-touched>=timeoutMs) { idle=true; dashboard(); }
  uint16_t x,y;
  const auto touch=Touch::read(x,y,sensitivity);
  if (touch==TouchState::point) {
    touched=millis();
    if (!pressed) {
      pressed=true;
      began=touched;
      waking=idle;
      interacting=idle && canvasReady() && canvas.interactive;
      gestureFrame=canvas.displayed;
      if (idle && !interacting) { idle=false; draw(); }
      startX=x; startY=y;
    }
    dx=int(x)-startX; dy=int(y)-startY;
    int pos=layout.grid(pages>1).slot(startX,startY);
    tap.sample(touched,dx,dy,pos>=0 && layout.grid(pages>1).slot(x,y)==pos);
    int id=page*perPage+pos;
    highlightButton(!waking && !tap.canceled && pos>=0 && !tile[id] && hasIcon[id] ? id : -1);
    if (highlighted>=0 && levelMode[id]>2 && tap.canTap() && openLevel(levelMode[id],touched-began)) {
      highlightButton(-1);
      pressed=false;
      tap=TapGuard{};
      levelPanel.show(id,true);
    }
  } else if (touch==TouchState::unstable) {
    // TFT_eSPI rejects unstable coordinates during fast movement.
    touched=millis();
    tap.cancel(touched);
    highlightButton(-1);
  } else if ((pressed || tap.canceled) && tap.released(millis())) {
    highlightButton(-1);
    bool run=pressed && !waking && tap.canTap();
    tap=TapGuard{};
    if (!pressed) { delay(15); return; }
    pressed=false;
    if (interacting) {
      interacting=false;
      if (millis()-began>=750 || !canvasReady() || !canvas.interactive) {
        idle=false; touched=millis(); draw();
      } else if (gestureFrame==canvas.displayed) {
        const auto g=layout.grid();
        auto px=[&](int v){ return uint8_t(constrain(v,0,g.width-1)*(canvas.portrait?120:160)/g.width); };
        auto py=[&](int v){ return uint8_t(constrain(v,0,g.height-1)*(canvas.portrait?160:120)/g.height); };
        uint8_t event[]={19,gestureFrame,px(startX),py(startY),px(startX+dx),py(startY+dy)};
        sendReply(event,sizeof event);
      }
      return;
    }
    int next=page+layout.swipe(dx,dy);
    int pos=layout.grid(pages>1).slot(startX,startY);
    if (!waking && next!=page && next>=0 && next<pages) {
      slideDirection=next-page;
      slideStart=millis()-16;
    } else if (run && pos>=0 && !tile[page*perPage+pos]) {
      int id=page*perPage+pos;
      if (hasIcon[id] && openLevel(levelMode[id],0)) {
        levelPanel.show(id,false);
        return;
      }
      uint8_t event[]={1,uint8_t(id+1),sequence++};
      if (secure && session==generation.load()) {
        buttons->setValue(event,sizeof event);
        buttons->notify();
      }
      if (serialLink.load()) sendSerialPacket(event,sizeof event);
    }
  }
  delay(pressed ? 4 : 15);
}
