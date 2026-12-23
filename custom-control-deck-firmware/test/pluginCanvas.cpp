#include <cassert>
#include "../src/pluginCanvas.h"

int main() {
  PluginCanvas canvas;
  uint8_t block[16]={5};
  assert(!canvas.begin(1,true));
  assert(canvas.begin(1,false));
  canvas.append(1,299,block);
  canvas.append(1,300,block);
  uint32_t hash=fingerprint(canvas.staging.get(),PluginCanvas::bytes);
  assert(!canvas.commit(2,hash,0));
  assert(canvas.commit(1,hash,3));
  assert(canvas.active[4784]==5 && canvas.portrait && canvas.interactive);
  assert(canvas.begin(2,true));
  canvas.append(2,0,block);
  assert(!canvas.commit(2,hash,0));
  assert(!canvas.active[0] && canvas.active[4784]==5);
}
