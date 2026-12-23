#pragma once
#include <BLEDevice.h>
#include <BLE2902.h>
#include <BLESecurity.h>
#include <atomic>

#define UUID(n) "728d320" n "-c701-4ce8-a897-f23aa31ac513"
struct Packet { uint8_t bytes[20]; size_t length; };
QueueHandle_t inbox;
BLECharacteristic *buttons, *proof;
std::atomic<bool> bleConnected{false}, secure{false}, restartAds{false}, serialLink{false};
std::atomic<int> pin{-1}, verifyCode{-1};
std::atomic<unsigned> generation{0};

inline void sendSerialPacket(const uint8_t* data, size_t len) {
  if (!data || len == 0 || len > 20) return;
  uint8_t checksum = uint8_t(len);
  for (size_t i = 0; i < len; ++i) checksum ^= data[i];
  uint8_t header[3] = { 0xAA, 0x55, uint8_t(len) };
  Serial.write(header, sizeof header);
  Serial.write(data, len);
  Serial.write(&checksum, 1);
}

inline void pollSerial() {
  static int stage = 0;
  static uint8_t len = 0, pos = 0, sum = 0;
  static Packet pkt{};
  while (Serial.available() > 0 && uxQueueSpacesAvailable(inbox)>0) {
    uint8_t b = uint8_t(Serial.read());
    if (stage == 0) {
      if (b == 0xAA) stage = 1;
    } else if (stage == 1) {
      if (b == 0x55) stage = 2;
      else if (b != 0xAA) stage = 0;
    } else if (stage == 2) {
      if (b >= 1 && b <= 20) {
        len = b;
        pos = 0;
        sum = b;
        pkt.length = b;
        stage = 3;
      } else {
        stage = (b == 0xAA) ? 1 : 0;
      }
    } else if (stage == 3) {
      pkt.bytes[pos++] = b;
      sum ^= b;
      if (pos == len) stage = 4;
    } else {
      if (b == sum) {
        serialLink = true;
        xQueueSend(inbox, &pkt, 0);
      }
      stage = 0;
    }
  }
}

class Security : public BLESecurityCallbacks {
  uint32_t onPassKeyRequest() override { return 0; }
  void onPassKeyNotify(uint32_t value) override { pin = value; }
  bool onSecurityRequest() override { return true; }
  bool onConfirmPIN(uint32_t) override { return false; }
  void onAuthenticationComplete(esp_ble_auth_cmpl_t result) override {
    pin = -1;
    secure = result.success && (result.auth_mode & ESP_LE_AUTH_REQ_MITM);
  }
};
class Connections : public BLEServerCallbacks {
  void onConnect(BLEServer*) override {
    bleConnected = true;
    int code = esp_random() % 1000000;
    char digits[7];
    snprintf(digits, sizeof digits, "%06d", code);
    proof->setValue(std::string(digits));
    verifyCode = code;
  }
  void onDisconnect(BLEServer*) override {
    bleConnected = false;
    secure = false;
    pin = verifyCode = -1;
    xQueueReset(inbox);
    generation++;
    restartAds = true;
  }
};
class Receiver : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic* c) override {
    auto value = c->getValue();
    if (!secure || value.empty() || value.size()>20) return;
    Packet p{};
    p.length = value.size();
    memcpy(p.bytes, value.data(), p.length);
    xQueueSend(inbox, &p, pdMS_TO_TICKS(100));
  }
};
constexpr char deckName[]="Custom Control Deck";
// This key also holds existing units' touch calibration and brightness.
constexpr char settingsNamespace[]="crowdeck";
String broadcastName=deckName;

bool validName(const uint8_t *bytes, size_t len) {
  if (!len || len>18 || bytes[0]==' ' || bytes[len-1]==' ') return false;
  for (size_t i=0;i<len;) {
    uint8_t c=bytes[i++];
    if (c<32 || c==127) return false;
    if (c<128) continue;
    if (c<0xc2 || c>0xf4) return false;
    int count=c<0xe0 ? 1 : c<0xf0 ? 2 : 3;
    if (i+count>len) return false;
    uint8_t next=bytes[i];
    if ((c==0xc2 && next<0xa0) || (c==0xe0 && next<0xa0) || (c==0xed && next>=0xa0) ||
        (c==0xf0 && next<0x90) || (c==0xf4 && next>=0x90)) return false;
    while (count--) if ((bytes[i++] & 0xc0)!=0x80) return false;
  }
  return true;
}

void setScanName() {
  BLEAdvertisementData scan;
  scan.setName(broadcastName.c_str());
  BLEDevice::getAdvertising()->setScanResponseData(scan);
}

bool saveName(const uint8_t *bytes, size_t len) {
  bool reset=len==1 && bytes[0]==0;
  if (!reset && !validName(bytes,len)) return false;
  char name[sizeof deckName]{};
  if (reset) memcpy(name,deckName,sizeof deckName);
  else memcpy(name,bytes,len);
  if (broadcastName==name) return true;
  Preferences prefs;
  if (!prefs.begin(settingsNamespace,false)) return false;
  bool saved=prefs.putString("bleName",name)==strlen(name);
  prefs.end();
  if (!saved) return false;
  broadcastName=name;
  auto ads=BLEDevice::getAdvertising();
  if (!bleConnected) ads->stop();
  esp_ble_gap_set_device_name(name);
  setScanName();
  if (!bleConnected) ads->start();
  return true;
}

void startRadio() {
  inbox = xQueueCreate(256, sizeof(Packet));
  if (!inbox) abort();
  BLEDevice::init(broadcastName.c_str());
  BLEDevice::setEncryptionLevel(ESP_BLE_SEC_ENCRYPT_MITM);
  BLEDevice::setSecurityCallbacks(new Security());
  BLESecurity security;
  security.setAuthenticationMode(ESP_LE_AUTH_REQ_SC_MITM_BOND);
  security.setCapability(ESP_IO_CAP_OUT);
  security.setInitEncryptionKey(ESP_BLE_ENC_KEY_MASK | ESP_BLE_ID_KEY_MASK);
  security.setRespEncryptionKey(ESP_BLE_ENC_KEY_MASK | ESP_BLE_ID_KEY_MASK);
  auto server = BLEDevice::createServer();
  server->setCallbacks(new Connections());
  auto service = server->createService(UUID("0"));
  buttons = service->createCharacteristic(UUID("1"), BLECharacteristic::PROPERTY_NOTIFY);
  auto ccc = new BLE2902();
  ccc->setAccessPermissions(ESP_GATT_PERM_READ_ENC_MITM | ESP_GATT_PERM_WRITE_ENC_MITM);
  buttons->addDescriptor(ccc);
  auto state = service->createCharacteristic(UUID("2"), BLECharacteristic::PROPERTY_WRITE);
  state->setAccessPermissions(ESP_GATT_PERM_WRITE_ENC_MITM);
  state->setCallbacks(new Receiver());
  proof = service->createCharacteristic(UUID("3"), BLECharacteristic::PROPERTY_READ);
  proof->setAccessPermissions(ESP_GATT_PERM_READ_ENC_MITM);
  service->start();
  auto ads = BLEDevice::getAdvertising();
  ads->addServiceUUID(UUID("0"));
  ads->setScanResponse(true);
  setScanName();
  ads->start();
}
