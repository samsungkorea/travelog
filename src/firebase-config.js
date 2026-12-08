// Firebase 웹 앱 설정
// Firebase 콘솔 → 프로젝트 설정 → 일반 → 내 앱(웹) → "SDK 설정 및 구성"의 firebaseConfig 값을 붙여 넣으세요.
// 이 값들은 공개되어도 되는 식별자예요. 데이터 보호는 firestore.rules(보안 규칙)가 담당해요.
// apiKey가 비어 있으면 로그인 기능 없이 이 브라우저에만 저장하는 모드로 동작해요.
export const firebaseConfig = {
  apiKey: '',
  authDomain: '',
  projectId: '',
  storageBucket: '',
  messagingSenderId: '',
  appId: '',
};
