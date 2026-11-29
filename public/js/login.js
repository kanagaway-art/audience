import { auth, signInWithEmailAndPassword, onAuthStateChanged } from './firebase-init.js';

const emailEl = document.getElementById('email');
const passwordEl = document.getElementById('password');
const errorEl = document.getElementById('error-msg');

onAuthStateChanged(auth, (user) => {
  if (user && !user.isAnonymous) {
    window.location.href = 'dashboard.html';
  }
});

document.getElementById('btn-login').addEventListener('click', async () => {
  errorEl.textContent = '';
  try {
    await signInWithEmailAndPassword(auth, emailEl.value.trim(), passwordEl.value);
    window.location.href = 'dashboard.html';
  } catch (e) {
    errorEl.textContent = 'ログインに失敗しました。メールアドレス/パスワードを確認してください。';
    console.error(e);
  }
});
