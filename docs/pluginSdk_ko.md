[English](pluginSdk.md) · **한국어**

# Custom Control Deck 플러그인 SDK v2

Manager는 설치한 패키지의 기능과 설정 화면을 읽고, 별도 Electron 세션의 샌드박스 안에서 JavaScript 모듈을 실행한다. 펌웨어에는 버튼 아이콘과 대기 화면 데이터를 전달한다. 새 설치에는 플러그인이 등록되지 않는다.

## 대기 화면

[달력 폴더](../custom-control-deck-manager/examples/plugins/calendar)를 복사해 ID와 이름을 바꾼다. 아래 예제는 manifest.json의 일부다. `idle`에는 화면을 최대 8개 선언한다. `layout`은 플러그인이 정하는 고유 ID다. 영문 소문자로 시작하고 소문자, 숫자, 하이픈으로 최대 32자까지 쓴다. 버튼 기능이 없다면 `actions`는 빈 배열이다. 설치 후 **화면 설정 → 표시 내용**에서 선택한다.

```json
{
  "actions": [],
  "idle": [{ "layout": "reading", "label": "Reading", "interval": 60 }],
  "origins": ["https://example.org"]
}
```

아래 index.js 예제의 주소와 origins를 실제 CORS 허용 API로 교체한다. JSON에서 value 값을 읽는 동안 Manager와 장치가 로딩 화면을 표시한다. 실패 시 오류를 표시하고 10초 후 재시도한다. 첫 화면은 즉시 로딩을 표시하고, 이후 갱신은 400ms 이상 걸릴 때만 표시한다.

```js
export async function onRender({ canvas, width, height, theme }) {
  const response = await fetch('https://example.org/reading', { signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw Error('Request failed');
  const { value } = await response.json();
  if (!Number.isFinite(value)) throw Error('Invalid reading');
  canvas.fillStyle = theme.accent;
  canvas.font = 'bold 24px sans-serif';
  canvas.fillText(String(value), width/2, height/2, width-8);
}
```

- `canvas`는 샌드박스 안의 OffscreenCanvas 2D 컨텍스트다. 가로 160×120, 세로 120×160이다. 텍스트 기본 정렬은 중앙이다. 이미지와 도형도 그릴 수 있다. 최종 색상은 `theme.background`, `surface`, `accent`, `text` 네 가지로 변환한다.
- `layout`, `now`(PC 현지 Date), `language`, `font`(선택한 글꼴 이름), `settings`, `setButton`이 제공된다. 글꼴 파일 자체는 전달되지 않는다. 사용할 수 없는 글꼴에는 대체 글꼴을 지정한다.
- `interval`은 렌더링 완료 후 다음 호출까지의 초 단위 정수다(1~3600, 기본 5). 미리보기에서도 플러그인이 실행된다. 네트워크 요청은 필요한 빈도로 제한한다.
- `interactive: true`이면 탭과 스와이프가 `gesture: [x0,y0,x1,y1]`로 전달된다. 일반 갱신은 null이다. 750ms 이상 누른 뒤 놓으면 버튼으로 돌아간다. 기본값에서는 한 번 터치해 돌아간다.

## 첫 플러그인 만들기

[Discord 예제](../custom-control-deck-manager/examples/plugins/discord)를 복사하거나 아래 여섯 파일을 같은 구조로 만든다. 이 예제는 버튼을 누르면 활성 앱으로 F5를 한 번 보낸다. F5가 어떤 동작을 하는지 대상 앱에서 먼저 확인한다.

**manifest.json**

```json
{
  "version": 2,
  "id": "refresh",
  "name": "Refresh",
  "languages": ["en", "ko"],
  "origins": [],
  "actions": [
    { "id": "reload", "label": "Reload", "shortcut": "F5", "icon": "arrow" }
  ]
}
```

**settings.json**

```json
[
  { "id": "enabled", "type": "checkbox", "label": "Enabled", "default": true }
]
```

**icons.json**

```json
{ "arrow": "M2 10H14V5L22 12L14 19V14H2Z" }
```

**locales/en.json**

```json
{ "description": "Send F5 to the active app.", "disabled": "Enable this action in plugin settings." }
```

**locales/ko.json**

```json
{ "description": "활성 앱에 F5를 보냅니다.", "disabled": "플러그인 설정에서 기능을 켜세요.", "Reload": "새로 고침", "Enabled": "활성화" }
```

**index.js**

```js
export function onPress({ settings }) {
  return settings.enabled ? 'shortcut' : 'disabled';
}
```

왼쪽 메뉴의 **플러그인 → ＋ 추가**에서 **manifest.json**을 선택한다. 설치 창에서 권한을 확인한다. **버튼 편집 → 플러그인**에서 기능을 선택한 뒤 전체 저장한다. 설정은 플러그인 설정에서 별도로 저장한다. 이 예제에서 활성화를 끈 뒤 누르면 F5 대신 안내가 표시된다.

## 실행과 상태 표시

| 내보내기 | 호출 시점 |
| --- | --- |
| onStart(context) | 저장된 버튼의 상태를 처음 읽거나 최초 실행·테스트 시 한 번 호출한다. 초기화 후 값을 반환하지 않거나 ok를 반환한다. |
| onPress(context) | 저장된 버튼을 누르거나 Manager에서 테스트할 때 호출한다. context.action은 기능 ID다. |
| onTest(context) | manifest에 probe를 true로 설정하고 저장된 연결 확인을 누르면 호출한다. |

함수는 Promise를 반환할 수 있다. 초기화와 각 호출의 제한 시간은 각각 12초다. 장기 연결은 onStart에서 열고 이벤트 핸들러를 등록한 뒤 초기화 함수는 종료한다. 설정을 저장하거나 마지막 버튼과 화면이 모두 해제되거나 플러그인을 삭제하면 기존 워커를 종료한다. Manager 종료 시에도 연결이 끊긴다.

- `context.settings`는 저장된 설정이다. 비밀번호는 해당 플러그인에서 읽을 수 있다. 로그나 상태 메시지에 비밀번호를 포함하지 않는다.
- `context.running`은 manifest에 processName을 지정했을 때 호출 직전에 확인한 실행 여부다. 확장자를 뺀 프로세스 이름을 사용한다. 예제는 Discord를 확인한다.
- `context.setButton('reload', {icon:'arrow', color:'#ff5252'})`는 해당 기능을 할당한 버튼들의 아이콘과 강조색을 바꾼다. 빈 객체로 기본 아이콘과 테마 색을 복원한다. Manager가 약 1초 간격으로 상태를 읽는다. 장치 반영 시간은 전송 상태에 따라 달라진다.
- `onPress`가 `shortcut`을 반환할 때만 그 기능에 선언된 키 조합을 한 번 보낸다. 보조 키는 Ctrl, Alt, Shift, Meta이며 마지막 기본 키와 +로 연결한다. 예를 들어 Ctrl+Shift+S를 사용한다. Meta는 macOS의 Command와 Windows의 Win이다.
- 성공하면 `ok` 또는 반환값 없이 종료한다. 사용자 안내는 영어 사전에 정의한 키를 반환한다. 번역이 없으면 영어를 표시한다. 알 수 없는 결과나 예외는 실패로 처리한다.

## 통신과 설정

[OBS 예제](../custom-control-deck-manager/examples/plugins/obs)는 WebSocket 로그인, 연결 테스트, 녹화 상태 구독과 아이콘 변경을 보여준다. 활성 녹화 중에는 시작 아이콘이 빨간색이고 일시정지 상태에 따라 전환 버튼의 모양이 바뀐다. OBS가 나중에 실행되면 연결 테스트나 다음 버튼 동작에서 다시 연결한다.

- origins에는 경로 없이 허용할 서버 주소를 최대 8개 지정한다. HTTPS와 WSS를 지원한다. HTTP와 WS는 127.0.0.1만 허용한다. 예를 들어 `ws://127.0.0.1:{port}`는 설정에서 port라는 정수 필드가 필요하며 범위는 1~65535다. 브라우저의 fetch와 WebSocket을 사용한다. CORS 등 서버 쪽 제한도 적용된다.
- settings.json은 최대 12개 필드의 배열이다. 각 필드에는 id, label, type이 필요하다. text는 문자열, checkbox는 불리언, number는 min과 max 사이의 정수를 default에 넣는다. password는 기본값을 지정하지 않는다. 설정이 없으면 빈 배열을 사용한다.
- 비밀번호는 Electron safeStorage로 암호화한다. 빈 상태로 저장하면 이전 값을 유지하며 별도 삭제 버튼으로 지운다. 플러그인이 허용된 서버로 비밀번호를 전송할 수 있으므로 개발자와 서버를 신뢰할 수 있을 때만 입력한다.
- icons.json에는 24×24 좌표계의 SVG 경로 데이터만 넣는다. 아이콘은 최대 32개, 경로당 1,024자다. 아이콘이 없으면 빈 객체를 사용한다. 파일 전체 SVG나 HTML은 받지 않는다.
- 버튼 기능은 1~16개(대기 화면 전용은 0개), 설치본은 최대 12개다. 플러그인 ID는 영문 소문자로 시작하며 소문자, 숫자, 하이픈으로 구성한다. 기능 ID는 대문자도 사용할 수 있다. 두 ID는 각각 최대 32자다. 기존 버튼과의 연결을 유지하려면 ID를 유지한다.
- 파일당 최대 64KiB이고 Manager가 표시하는 전체 플러그인 목록과 공개 설정의 합은 60,000바이트 이하다. 영어 사전이 필요하며 언어 파일은 languages에 등록한다. 기능과 필드의 영어 label을 번역 키로 쓴다.
- index.js는 하나의 ES 모듈로 배포한다. Node.js, 파일 시스템, 셸, Manager IPC는 제공하지 않는다. 패키지 자체는 실행 코드이므로 출처를 확인한다.

[언어 추가](languages_ko.md#플러그인-번역)에서 언어 파일 작성 예제를 확인할 수 있다.

## 저장과 이전 버전

설치 시 패키지 사본을 Manager의 userData/shortcuts.json에 저장한다. 수정한 코드를 설치하려면 해당 버튼 할당을 해제하고 전체 저장한 뒤 기존 플러그인을 삭제하고 다시 추가한다. 삭제 시 설정도 삭제된다. 기존 버전 1의 단축키 JSON은 그대로 지원한다. 기존 OBS와 Discord 버튼은 번들에 포함된 호환 예제에 연결된다. 예전 obs.json은 변경하지 않으며 기존 설치본의 설정을 읽는 용도로만 사용한다.

## 검증 순서

Node.js와 npm을 준비하고 Manager 폴더에서 npm ci를 실행한다. npm run check로 타입을 확인하고 npm run test:backend로 패키지 검증과 이전 설정 복원 사례를 검사한다. npm run build 후 npm start로 별도 테스트 프로필에서 확인한다.

1. 설치 취소 시 목록이 바뀌지 않는지, 언어를 바꾸면 설명과 설정 라벨이 갱신되는지 확인한다.
2. OBS에서 테스트용 서버를 켜고 올바른 비밀번호와 잘못된 비밀번호로 각각 연결을 확인한다. 테스트 중에는 녹화가 시작되지 않아야 한다.
3. 테스트 녹화만 사용해 시작, 일시정지, 재개, 종료와 아이콘 변화를 확인한다. Discord를 종료한 상태에서는 키 입력이 전송되지 않아야 한다.
4. 설정 저장과 재시작 후 버튼과 암호가 유지되는지, 마지막 할당 해제 후 연결이 종료되는지 확인한다.
