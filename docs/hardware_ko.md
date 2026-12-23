[English](hardware.md) · **한국어**

# Custom Control Deck 하드웨어 프로필

[펌웨어 루트](../custom-control-deck-firmware/)에서 PlatformIO 환경을 선택한다. 인자를 생략한 `pio run`은 기존 CrowPanel 2.8 한 대만 대상으로 한다. 다른 두 환경은 특정 완제품의 핀 배치를 보증하지 않는 ESP32 배선 예시다.

| 모델 번호 | 환경 | SPI LCD · 가로 해상도 | 터치 | SD |
| --- | --- | --- | --- | --- |
| 1 | `crowpanel28` | ILI9341 · 320×240 | XPT2046 · SPI | VSPI |
| 2 | `st7789-ft6236` | ST7789 · 320×240 | FT6236 · I²C | 없음 |
| 3 | `ili9488-xpt2046` | ILI9488 · 480×320 | XPT2046 · SPI | 없음 |

```sh
pio run -e crowpanel28 -e st7789-ft6236 -e ili9488-xpt2046
```

빌드 결과는 `.pio/build/<환경 이름>/firmware.bin`이다. 이 명령은 보드에 기록하지 않는다. 세 환경 모두 ESP32 Arduino와 TFT_eSPI를 사용한다. 새 보드는 BLE, 시리얼, SPI 호스트, 핀, 메모리, Arduino LEDC API 호환성을 먼저 확인한다.

새 모델의 CCD_MODEL_ID는 사용하지 않은 1~255 번호로 지정한다. 0은 구버전용이며 기존 번호는 재사용하지 않는다. 저장소의 두 프로젝트 폴더 이름을 유지하고 펌웨어 루트에서 `node scripts/profiles.mjs`를 실행한다. `node scripts/profiles.mjs --check`로 일치 여부를 확인한 뒤 Manager의 `src/shared/modelProfiles.ts`도 함께 반영한다.

## 조합 추가

1. 비슷한 `.ini`를 [profiles 폴더](../custom-control-deck-firmware/profiles/)에 복사하고 첫 줄의 환경 이름을 변경한다. `platformio.ini`가 `profiles/*.ini`를 읽으므로 등록 목록을 수정할 필요가 없다.
2. `build_flags`에서 `${deck.flags}`를 유지하고 핀 묶음 하나, 터치 묶음 하나, LCD 드라이버 하나와 주파수를 지정한다. SD가 있으면 `${sd_vspi.flags}`를 추가한다. 새 배선은 공통 설정을 수정하지 말고 복사한 파일에 고유한 섹션으로 둔다. `board`는 기본 esp32dev에서 필요한 경우에만 바꾼다.
3. 예를 들어 ILI9341과 FT6236을 조합하려면 아래 내용을 `profiles/desk.ini`에 저장하고 `pio run -e desk`로 빌드한다.

```ini
[env:desk]
custom_name = Desk
custom_hardware = ILI9341 + FT6236
lib_deps =
    ${env.lib_deps}
    Wire
build_flags =
    ${deck.flags}
    -D CCD_MODEL_ID=4
    -D CCD_PANEL=320,240
    -D CCD_LANDSCAPE=3,2,96
    -D CCD_PORTRAIT=2,3,92
    ${spi_hspi.flags}
    ${ft6236.flags}
    -D ILI9341_DRIVER
    -D SPI_FREQUENCY=40000000
```

4. 새 터치 칩은 `src/hardware/<이름>.h`를 추가해 `CCD_TOUCH_DRIVER=<이름>`으로 고른다. `Touch` 네임스페이스에 기존 드라이버와 같은 `begin`, `orient`, `read`, `contact`를 구현한다. `read`는 회전 후 화면 좌표를 반환한다. 좌표가 불안정하거나 멀티터치인 경우 `TouchState::unstable`로 탭을 취소한다. 필요한 라이브러리는 해당 환경의 `lib_deps`에 추가한다.
5. CCD_PANEL은 가로 기준 너비와 높이다. TFT_eSPI의 기본 세로 해상도와 일치해야 한다. CCD_LANDSCAPE와 CCD_PORTRAIT에는 각각 열, 행, 버튼 한 변(px)을 지정한다. 두 스와이프 방향에서 페이지 표시 영역과 여백을 확보하는지 빌드 시 검사한다. 실제 페이지 수는 부팅 후 확보한 메모리로 결정된다.

### 모델 목록 반영과 첫 연결

예제의 `desk`는 새 환경 이름으로, 번호 4는 미사용 번호로 교체한다. `custom_name`은 Manager의 모델 이름이고 `custom_hardware`는 LCD와 터치 조합 설명이다. 배치의 열·행·한 변을 C, R, S로 두면 각 방향에서 다음 두 조건을 모두 만족해야 한다.

- C × (S + 6) + 2 ≤ 화면 너비 − 12
- R × (S + 6) + 2 ≤ 화면 높이 − 20

간격 6px, 외곽 4px 이상과 두 스와이프 방향의 표시 영역을 포함한 계산이다. 세로 모드는 너비와 높이를 바꿔 확인한다. 예를 들어 480×320은 가로 `5,3,87`, 세로 `3,5,85`가 들어간다.

Node.js와 PlatformIO를 준비한 뒤 저장소 최상위에서 실행한다.

```sh
cd custom-control-deck-firmware
node scripts/profiles.mjs
node scripts/profiles.mjs --check
pio run -e desk
cd ../custom-control-deck-manager
npm ci
npm run build
```

중복 번호나 잘못된 배치로 생성이 실패하면 해당 ini를 수정한다. 생성된 `src/shared/modelProfiles.ts`는 직접 편집하지 않는다. 새 ini와 생성 파일, 필요한 드라이버를 같은 변경으로 관리한다.

배선과 포트를 대조한 후 펌웨어 폴더에서 `pio run -e desk -t upload --upload-port PORT`의 PORT를 실제 포트로 바꿔 업로드한다. 부팅 로그의 `Icon slots`로 확보한 칸 수를 확인하고 시리얼 모니터를 닫는다. Manager에서 새 모델을 선택해 USB와 BLE를 각각 확인한다. 가로·세로 및 반전 상태에서 네 모서리와 마지막 페이지의 끝 버튼을 누르고, 두 스와이프 방향에서 페이지 표시 영역 터치로 버튼이 실행되지 않는지 확인한다.

## 배선과 보정

- `spi_hspi`의 SCLK/MOSI/MISO는 GPIO 14/13/12, LCD CS/DC는 15/2, RST는 별도 제어 없음, 백라이트는 GPIO 27의 HIGH 활성 PWM, 보정 버튼은 GPIO 0이다. 실제 회로도에서 확인한 핀만 사용한다. GPIO 12의 부팅 스트랩 조건은 [Espressif 문서](https://docs.espressif.com/projects/esptool/en/latest/esp32/advanced-topics/boot-mode-selection.html)를 확인한다.
- XPT2046은 SPI를 공유하고 CS는 GPIO 33이다. [TFT_eSPI의 ILI9488 배선 주의사항](https://github.com/Bodmer/TFT_eSPI/blob/master/User_Setup.h)에 따라 이 조합에서는 LCD의 SDO를 공유 MISO에 연결하지 않는다. 터치 DOUT은 MISO에 연결한다. 패널 교체 시 BOOT 재보정을 하거나 `CCD_CAL_KEY`에 15자 이하의 고유 키를 지정한다.
- FT6236은 [FT62xx 레지스터](https://github.com/adafruit/Adafruit_FT6206_Library/blob/master/Adafruit_FT6206.cpp)를 사용한다. I²C 주소는 0x38이며 SDA/SCL은 GPIO 21/22다. 터치 원점에 맞게 `CCD_TOUCH_ROTATION`을 0~3으로 설정한다. 원시 좌표는 패널 픽셀과 1:1이어야 한다. TFT_eSPI 자체의 TOUCH_CS 미설정 경고는 별도 I²C 터치 드라이버를 사용하기 때문이다.
- SD가 없는 프로필은 사진 모드에서 SD 미구성 안내를 표시한다. 기존 SD의 사진 파일도 계속 읽는다.

## 검증

아래 명령은 펌웨어 루트에서 실행한다.

호스트에서 두 해상도의 슬롯 경계와 회전을 확인한다. 아래 명령의 hardware를 dashboard 또는 gestures로 바꾸면 그리기와 터치 판정도 확인할 수 있다.

```sh
c++ -std=c++11 -Isrc -DTFT_WIDTH=240 -DTFT_HEIGHT=320 test/hardware.cpp -o /tmp/ccd-small && /tmp/ccd-small
c++ -std=c++11 -Isrc -DTFT_WIDTH=320 -DTFT_HEIGHT=480 -DCCD_PANEL=480,320 -DCCD_LANDSCAPE=5,3,87 -DCCD_PORTRAIT=3,5,85 test/hardware.cpp -o /tmp/ccd-large && /tmp/ccd-large
c++ -std=c++11 -Isrc test/iconStorage.cpp -o /tmp/ccd-storage && /tmp/ccd-storage
```

실기에서는 부팅 표시, 백라이트, 터치 네 모서리와 각 버튼 중심, 네 회전 방향, 스와이프 두 방향, USB·BLE 재연결을 확인한다.
