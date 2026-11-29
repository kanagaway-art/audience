// Firebase 初期化(共通)。すべてのページはこのモジュールを import して使う。
// 無料(Spark)プランの範囲で完結させるため、Cloud Functions は使用しない。
// Firestore Security Rules がテナント分離・ロール制御の唯一の防衛線になる点に注意。

import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {
  getAuth,
  signInAnonymously,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {
  getFirestore,
  serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { firebaseConfig } from './firebase-config.js';

// TODO(open-question): 本番運用時のリージョン/プロジェクト分離(dev/staging/prod)は別途検討する。
// 現在は既存の学習用プロジェクトを流用した単一環境のプロトタイプ。
// 実際の設定値は firebase-config.js(Git管理対象外)に分離している。
// 初回セットアップ時は firebase-config.sample.js をコピーして作成すること。

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

export {
  signInAnonymously,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  serverTimestamp,
};
