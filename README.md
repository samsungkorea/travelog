# ✈ travelog

다녀온 나라를 세계 지도에 칠하고 기록하는 나만의 여행 지도.

## 기능

- **지도에 칠하기** — 상단에서 `다녀옴 / 살아봄 / 가고 싶음 / 지우개`를 고르고 나라를 누르면 바로 칠해져요. 같은 상태로 다시 누르면 해제. 확대·이동(드래그, 핀치, 휠) 지원.
- **작은 나라도 쉽게** — 싱가포르·몰디브 같은 작은 나라는 지도 위에 점으로 표시돼요.
- **통계** — UN 기준 195개국 중 몇 개국을 갔는지, 세계 몇 %인지, 7대륙 중 몇 곳인지, 대륙별 진행률.
- **나라 목록** — 한/영 검색, 상태·대륙 필터, 목록에서 바로 상태 변경.
- **나라별 상세** — 처음 간 해, 메모 기록, "지도에서 보기"로 해당 나라로 확대.
- **공유** — 공유 링크(받은 사람은 읽기 전용으로 보고, 원하면 자기 기록으로 가져오기), 1200×630 공유 카드 이미지 저장.
- **백업** — JSON 내보내기/불러오기.
- **로그인 동기화 (선택)** — Firebase를 연결하면 Google 로그인으로 여러 기기에서 같은 기록을 실시간으로 볼 수 있어요. 연결하지 않으면 브라우저(localStorage)에만 저장돼요.

## Firebase 연결

1. [Firebase 콘솔](https://console.firebase.google.com)에서 프로젝트를 만들고 **웹 앱**을 추가해요.
2. 나오는 `firebaseConfig` 값을 `src/firebase-config.js`에 붙여 넣어요. 공개돼도 되는 값이에요.
3. **Authentication → 로그인 방법**에서 **Google**을 사용 설정해요.
4. **Authentication → 설정 → 승인된 도메인**에 사이트 도메인(예: `samsungkorea.kr`)을 추가해요.
5. **Firestore Database**를 만들고, **규칙** 탭에 `firestore.rules` 내용을 붙여 넣고 게시해요.
   (Firebase CLI를 쓴다면 `firebase deploy --only firestore:rules`)

데이터는 `users/{uid}`(여행 기록)와 `profiles/{uid}`(닉네임·캐릭터·사진)에 저장되고, 보안 규칙상 본인만 읽고 쓸 수 있어요. 프로필 사진은 160px로 줄여 문서에 함께 저장해요.
처음 로그인할 때 이 기기 기록과 계정 기록이 다르면 **합치기 / 계정 기록 / 이 기기 기록** 중에서 고를 수 있어요.

## 배포

빌드 과정이 없는 정적 사이트예요. GitHub Pages 설정에서 **Deploy from a branch → `main` / `(root)`**로 두면 `main`에 푸시할 때마다 그대로 배포돼요.

## 개발

```bash
npm install
npm run dev          # 로컬 개발 서버 (아무 정적 서버로 열어도 됨)
npm run build:data   # 국가 데이터·국기·지도 파일 재생성 (보통 필요 없음)
npm run build:vendor # vendor/d3.js, vendor/firebase.js 재생성 (보통 필요 없음)
```

## 데이터 출처

- 지도: [world-atlas](https://github.com/topojson/world-atlas) (Natural Earth 1:50m)
- 국기: [flag-icons](https://github.com/lipis/flag-icons)
- 나라 이름: 브라우저 표준 `Intl.DisplayNames`(한국어) + 일부 보정
- 폰트: [Pretendard](https://github.com/orioncactus/pretendard)
