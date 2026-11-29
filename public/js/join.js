import { auth, db, serverTimestamp, signInAnonymously, onAuthStateChanged } from './firebase-init.js';
import { computeMediaTimeMs, generateIdempotencyKey, PARTICIPANT_NOTICE } from './common.js';
import {
  doc,
  setDoc,
  addDoc,
  updateDoc,
  collection,
  onSnapshot,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

const params = new URLSearchParams(window.location.search);
const orgId = params.get('org');
const sessionId = params.get('session');

if (!orgId || !sessionId) {
  document.body.innerHTML = '<p>参加用リンクが正しくありません。運営者にお問い合わせください。</p>';
  throw new Error('missing org/session param');
}

document.getElementById('participant-notice').textContent = PARTICIPANT_NOTICE;

const sessionRef = doc(db, 'organizations', orgId, 'sessions', sessionId);
const filmTitleEl = document.getElementById('film-title');
const statusMessageEl = document.getElementById('status-message');
const consentCard = document.getElementById('consent-card');
const reactionCard = document.getElementById('reaction-card');
const consentCheckbox = document.getElementById('consent-checkbox');
const btnJoin = document.getElementById('btn-join');
const feedbackEl = document.getElementById('feedback-message');
const btnWithdraw = document.getElementById('btn-withdraw');

let latestSession = null;
let currentUser = null;
let joined = false;
let lastReactionRef = null;
let lastReactionWithdrawable = false;

const errorBannerEl = document.getElementById('error-banner');
function showError(message, err) {
  console.error(message, err);
  if (errorBannerEl) {
    errorBannerEl.style.display = 'block';
    errorBannerEl.textContent = err ? `${message}: ${err.code || err.message || err}` : message;
  }
}

consentCheckbox.addEventListener('change', () => {
  btnJoin.disabled = !consentCheckbox.checked;
});

function renderStatus() {
  if (!latestSession) return;
  filmTitleEl.textContent = `${latestSession.filmTitle || ''} ${latestSession.versionLabel || ''}`;

  if (latestSession.currentState === 'ended') {
    statusMessageEl.style.display = 'block';
    statusMessageEl.textContent = 'この上映は終了しました。ご参加ありがとうございました。';
    reactionCard.style.display = 'none';
    return;
  }
  if (!latestSession.reactionsOpen) {
    statusMessageEl.style.display = 'block';
    statusMessageEl.textContent = '現在、反応の受付時間外です。開始までそのままお待ちください。';
  } else {
    statusMessageEl.style.display = 'none';
  }

  if (joined) {
    reactionCard.style.display = 'block';
    const disabled = !latestSession.reactionsOpen;
    document.getElementById('btn-like').disabled = disabled;
    document.getElementById('btn-bored').disabled = disabled;
    document.getElementById('btn-unclear').disabled = disabled;
  }
}

onSnapshot(
  sessionRef,
  (snap) => {
    latestSession = snap.data();
    renderStatus();
  },
  (err) => {
    // 匿名ログイン完了前の一瞬だけ permission-denied になることがあるが、
    // ログイン完了後にSDKが自動的にリスナーを再開するため無視してよい。
    console.warn('session snapshot error (will retry after auth):', err.code);
  },
);

async function initAuth() {
  return new Promise((resolve) => {
    const unsub = onAuthStateChanged(auth, (user) => {
      if (user) {
        unsub();
        resolve(user);
      }
    });
    signInAnonymously(auth).catch((e) => console.error('anonymous sign-in failed', e));
  });
}

btnJoin.addEventListener('click', async () => {
  errorBannerEl && (errorBannerEl.style.display = 'none');
  if (!consentCheckbox.checked) return;
  if (!currentUser) {
    showError('ログイン準備中です。数秒待ってからもう一度お試しください。');
    return;
  }
  try {
    const participantRef = doc(
      db,
      'organizations',
      orgId,
      'sessions',
      sessionId,
      'participants',
      currentUser.uid,
    );
    await setDoc(participantRef, {
      joinedAt: serverTimestamp(),
      consentAt: serverTimestamp(),
      consentVersion: 1,
    });
    joined = true;
    consentCard.style.display = 'none';
    renderStatus();
  } catch (err) {
    showError('参加処理に失敗しました', err);
  }
});

function syncQualityNow() {
  const anchor = latestSession?.playbackAnchor;
  if (latestSession?.currentState === 'playing' && (!anchor || !anchor.clientAnchorAtMs)) {
    return 'unknown';
  }
  return 'good';
}

async function submitReaction(category) {
  errorBannerEl && (errorBannerEl.style.display = 'none');
  if (!currentUser) {
    showError('ログイン準備中です。数秒待ってからもう一度お試しください。');
    return;
  }
  if (!latestSession?.reactionsOpen || latestSession?.currentState === 'ended') return;
  try {
    const now = Date.now();
    const mediaTimeMs = computeMediaTimeMs(latestSession, now) ?? 0;
    const reactionsRef = collection(
      db,
      'organizations',
      orgId,
      'sessions',
      sessionId,
      'reactions',
    );
    const docRef = await addDoc(reactionsRef, {
      participantUid: currentUser.uid,
      category,
      clientEventAt: now,
      serverReceivedAt: serverTimestamp(),
      mediaTimeMs,
      syncQuality: syncQualityNow(),
      pausedAtTap: latestSession.currentState !== 'playing',
      idempotencyKey: generateIdempotencyKey(),
      withdrawnAt: null,
      schemaVersion: 1,
    });
    lastReactionRef = docRef;
    lastReactionWithdrawable = true;
    btnWithdraw.style.display = 'inline-block';
    feedbackEl.textContent = '送信しました。ありがとうございます。';
    setTimeout(() => {
      if (feedbackEl.textContent === '送信しました。ありがとうございます。') {
        feedbackEl.textContent = '';
      }
    }, 2500);
  } catch (err) {
    showError('反応の送信に失敗しました', err);
  }
}

document.getElementById('btn-like').addEventListener('click', () => submitReaction('like'));
document.getElementById('btn-bored').addEventListener('click', () => submitReaction('bored'));
document.getElementById('btn-unclear').addEventListener('click', () => submitReaction('unclear'));

btnWithdraw.addEventListener('click', async () => {
  errorBannerEl && (errorBannerEl.style.display = 'none');
  if (!lastReactionRef || !lastReactionWithdrawable) return;
  try {
    await updateDoc(lastReactionRef, { withdrawnAt: serverTimestamp() });
    lastReactionWithdrawable = false;
    btnWithdraw.style.display = 'none';
    feedbackEl.textContent = '直前の反応を取り消しました。';
  } catch (err) {
    showError('取消しに失敗しました', err);
  }
});

initAuth().then((user) => {
  currentUser = user;
});
