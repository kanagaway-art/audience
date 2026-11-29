import { auth, onAuthStateChanged } from './firebase-init.js';

// スタッフ向けページの先頭で呼び出す。ログイン済みのスタッフ(匿名以外)の user を resolve する。
export function requireStaffAuth() {
  return new Promise((resolve) => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      unsubscribe();
      if (!user || user.isAnonymous) {
        window.location.href = 'login.html';
        return;
      }
      resolve(user);
    });
  });
}
