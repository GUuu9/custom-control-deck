[English](languages.md) · **한국어**

# 언어 추가

Manager의 기본 언어는 영어다. 영어 문구가 번역 키이며 언어 선택은 설정 화면, 메뉴, 트레이와 플러그인에 적용된다. 아래는 일본어(`ja`)를 추가하는 예시다.

## Manager 번역

작업 경로는 [custom-control-deck-manager](../custom-control-deck-manager/)다.

1. [영어 원문 목록](../custom-control-deck-manager/src/shared/locales/en.ts)을 기준으로 [한국어 사전](../custom-control-deck-manager/src/shared/locales/ko.ts)을 같은 폴더의 `ja.ts`로 복사한다.
2. 내보내는 이름을 `ja`로 바꾼다. 왼쪽 영어 키와 문장 부호는 유지하고 오른쪽 값만 번역한다. 아래 예시는 전체 사전 중 세 항목이다. 모든 원문 키가 있어야 타입 검사를 통과한다.

```ts
import type { Message } from './en.ts';

export const ja = {
  "Settings": "設定",
  "Language": "言語",
  "Page {0}": "{0} ページ",
  // 나머지 원문 키도 같은 방식으로 번역한다.
} satisfies Record<Message, string>;
```

3. [language.ts](../custom-control-deck-manager/src/shared/language.ts)에 새 사전을 import하고 기존 languages와 catalogs에 각각 등록한다. 기존 선언을 아래처럼 수정하고 defaultLanguage는 en으로 유지한다.

```ts
import { ja } from './locales/ja.ts';

export const languages = { en: 'English', ko: '한국어', ja: '日本語' };
export type Language = keyof typeof languages;
const catalogs: Record<Exclude<Language, typeof defaultLanguage>, Readonly<Record<string, string>>> = { ko, ja };
```

4. [언어 검사](../custom-control-deck-manager/test/shared/language.test.ts)에 새 사전을 import한다. 한국어에 적용한 키 목록 비교와 자리표시자 비교를 새 사전에도 적용한다. 언어 전환 후 `t('Page {0}', 2)`가 `2 ページ`로 표시되는지 확인한다.

### 문구 추가와 변경

- 새 문구는 en.ts의 en 배열에 한 번 등록하고 각 사전에 같은 키를 추가한다. 화면과 메뉴에서는 `t('Settings')`처럼 호출한다.
- `{0}`, `{1}`의 순서는 바꿔도 된다. 개수와 번호는 유지한다. 단축키, 기능 ID, 저장된 설정 키는 번역하지 않는다.
- 기존 영어 원문을 바꿀 때는 호출부와 번역 사전의 키도 함께 변경한다. 언어 코드가 유효하지 않거나 번역이 없으면 영어 원문을 사용한다.
- 펌웨어의 연결 대기 문구와 운영체제 자체 대화상자는 Manager 사전의 적용 범위 밖이다.

## 플러그인 번역

SDK v2의 번역은 각 플러그인 폴더에 둔다. Manager의 언어 목록에 등록된 코드와 일치해야 설정 화면에서 선택할 수 있다. SDK는 소문자 2~3자리 코드를 지원한다.

1. [OBS 예제](../custom-control-deck-manager/examples/plugins/obs/)의 manifest.json에서 `"languages": ["en", "ko", "ja"]`처럼 언어를 추가한다.
2. locales/en.json을 복사해 locales/ja.json을 만든다. description은 사용 안내, done과 offline 등은 index.js가 반환하는 결과 키다. 기능 이름과 설정 항목은 manifest.json과 settings.json에 적힌 **영어 label**을 키로 사용한다.

```json
{
  "description": "OBS Studio の WebSocket サーバーを有効にしてください。",
  "Start recording": "録画開始",
  "Port": "ポート",
  "done": "録画操作が完了しました。",
  "offline": "OBS とサーバー設定を確認してください。"
}
```

3. [SDK 가이드](pluginSdk_ko.md)에 따라 폴더 전체를 배포한다. 설치 시 복사된 파일은 원본을 바꿔도 갱신되지 않는다. 새 번역은 별도 테스트 프로필에서 manifest.json을 가져와 확인한다. 기존 플러그인을 삭제하면 연결 설정도 삭제된다.

단축키 전용 v1 JSON은 description에 `"ja"` 항목을 추가한다. 영어 안내는 유지한다. 예시는 [studio.json](../custom-control-deck-manager/examples/plugins/studio.json)을 참고한다.

## 확인 방법

[Manager 설치](manager_ko.md#설치와-실행)에 따라 의존성을 준비한 뒤 Manager 폴더에서 실행한다.

```sh
npm run check
node --test test/shared/language.test.ts
npm run build
npm start
```

**Settings → Language → 日本語**를 선택한다. 설정 화면, 트레이, 버튼 편집, 플러그인 안내가 바뀌고 재실행 후에도 선택이 유지되는지 확인한다. 긴 번역이 잘리면 [deck.css](../custom-control-deck-manager/src/frontend/deck.css)에서 줄바꿈과 간격을 조정한다.
