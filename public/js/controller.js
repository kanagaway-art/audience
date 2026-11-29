import { db, serverTimestamp } from './firebase-init.js';
import { requireStaffAuth } from './auth-guard.js';
import { computeMediaTimeMs, formatMs } from './common.js';
import {
  doc,
  getDoc,
  updateDoc,
  collection,
  addDoc,
  query,
  orderBy,
  limit,
  onSnapshot,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

const params = new URLSearchParams(window.location.search);
const orgId = params.get('org');
const sessionId = params.get('session');

if (!orgId || !sessionId) {
  document.body.innerHTML = '<p>org / session パラメータが不正です。</p>';
  throw new Error('missing org/session param');
}

const sessionRef = doc(db, 'organizations', orgId, 'sessions', sessionId);
const eventsRef = collection(db, 'organizations', orgId, 'sessions', sessionId, 'playbackEvents');

const stateLabelEl = document.getElementById('state-label');
const receptionLabelEl = document.getElementById('reception-label');
const syncLabelEl = document.getElementById('sync-label');
const mediaTimeEl = document.getElementById('media-time');
const sessionTitleEl = document.getElementById('session-title');
const joinLinkTextEl = document.getElementById('join-link-text');
const analysisLinkEl = document.getElementById('analysis-link');
const eventLogEl = document.getElementById('event-log');

let latestSession = null;
let tickHandle = null;

const errorBannerEl = document.getElementById('error-banner');
function showError(message, err) {
  console.error(message, err);
  if (errorBannerEl) {
    errorBannerEl.style.display = 'block';
    errorBannerEl.textContent = err ? `${message}: ${err.code || err.message || err}` : message;
  }
}
function wrap(label, fn) {
  return async () => {
    errorBannerEl && (errorBannerEl.style.display = 'none');
    try {
      await fn();
    } catch (err) {
      showError(label, err);
    }
  };
}

function render() {
  if (!latestSession) return;
  stateLabelEl.textContent = latestSession.currentState;
  receptionLabelEl.textContent = latestSession.reactionsOpen ? '受付中' : '停止中';
  sessionTitleEl.textContent = `${latestSession.filmTitle || ''} ${latestSession.versionLabel || ''}`;

  const now = Date.now();
  const mediaMs = computeMediaTimeMs(latestSession, now);
  mediaTimeEl.textContent = formatMs(mediaMs ?? 0);

  // 簡易な同期品質表示: アンカーからの経過が極端に長い、あるいはplayback中にclientAnchorAtMsが無い場合はdegraded扱い
  const anchor = latestSession.playbackAnchor;
  if (latestSession.currentState === 'playing' && (!anchor || !anchor.clientAnchorAtMs)) {
    syncLabelEl.textContent = 'unknown';
  } else {
    syncLabelEl.textContent = 'good';
  }
}

onSnapshot(
  sessionRef,
  (snap) => {
    latestSession = snap.data();
    render();
  },
  (err) => console.warn('session snapshot error (will retry after auth):', err.code),
);

onSnapshot(
  query(eventsRef, orderBy('sequence', 'desc'), limit(5)),
  (snap) => {
    const rows = [];
    snap.forEach((d) => {
      const e = d.data();
      rows.push(`${e.type} @ ${formatMs(e.mediaTimeMs)}`);
    });
    eventLogEl.textContent = rows.length ? rows.join(' / ') : '(なし)';
  },
  (err) => console.warn('events snapshot error (will retry after auth):', err.code),
);

// 1秒おきに再生中の表示時刻を更新
tickHandle = setInterval(render, 500);

const joinUrl = new URL(`join.html?org=${orgId}&session=${sessionId}`, window.location.href).href;
const analysisUrl = new URL(`analysis.html?org=${orgId}&session=${sessionId}`, window.location.href).href;
joinLinkTextEl.textContent = joinUrl;
analysisLinkEl.href = analysisUrl;

document.getElementById('btn-open-join').addEventListener('click', () => {
  window.open(joinUrl, '_blank', 'noopener');
});

// eslint-disable-next-line no-undef
new QRCode(document.getElementById('qrcode'), {
  text: joinUrl,
  width: 180,
  height: 180,
});

async function getNextSequence() {
  const snap = await getDoc(sessionRef);
  const s = snap.data();
  return (s.lastEventSequence || 0) + 1;
}

async function appendEvent(type, mediaTimeMs, actorUid) {
  const sequence = await getNextSequence();
  await addDoc(eventsRef, {
    type,
    mediaTimeMs,
    sequence,
    serverAt: serverTimestamp(),
    actorUid,
    source: 'manual',
  });
  await updateDoc(sessionRef, { lastEventSequence: sequence });
}

function currentMediaTimeMsNow() {
  return computeMediaTimeMs(latestSession, Date.now()) ?? 0;
}

requireStaffAuth().then((user) => {
  document.getElementById('btn-open-reception').addEventListener(
    'click',
    wrap('受付の開始に失敗しました', async () => {
      await updateDoc(sessionRef, { reactionsOpen: true, updatedAt: serverTimestamp() });
    }),
  );
  document.getElementById('btn-close-reception').addEventListener(
    'click',
    wrap('受付の終了に失敗しました', async () => {
      await updateDoc(sessionRef, { reactionsOpen: false, updatedAt: serverTimestamp() });
    }),
  );

  document.getElementById('btn-start').addEventListener(
    'click',
    wrap('開始に失敗しました', async () => {
      const now = Date.now();
      await appendEvent('start', 0, user.uid);
      await updateDoc(sessionRef, {
        currentState: 'playing',
        status: 'playing',
        playbackAnchor: { mediaTimeMs: 0, clientAnchorAtMs: now, serverAt: serverTimestamp() },
        updatedAt: serverTimestamp(),
      });
    }),
  );

  document.getElementById('btn-pause').addEventListener(
    'click',
    wrap('一時停止に失敗しました', async () => {
      const mediaMs = currentMediaTimeMsNow();
      await appendEvent('pause', mediaMs, user.uid);
      await updateDoc(sessionRef, {
        currentState: 'paused',
        status: 'paused',
        playbackAnchor: { mediaTimeMs: mediaMs, clientAnchorAtMs: null, serverAt: serverTimestamp() },
        updatedAt: serverTimestamp(),
      });
    }),
  );

  document.getElementById('btn-resume').addEventListener(
    'click',
    wrap('再開に失敗しました', async () => {
      const now = Date.now();
      const mediaMs = latestSession.playbackAnchor?.mediaTimeMs ?? 0;
      await appendEvent('resume', mediaMs, user.uid);
      await updateDoc(sessionRef, {
        currentState: 'playing',
        status: 'playing',
        playbackAnchor: { mediaTimeMs: mediaMs, clientAnchorAtMs: now, serverAt: serverTimestamp() },
        updatedAt: serverTimestamp(),
      });
    }),
  );

  document.getElementById('btn-seek').addEventListener(
    'click',
    wrap('シークに失敗しました', async () => {
      const input = window.prompt('新しいメディア時刻を mm:ss または秒数で入力してください');
      if (!input) return;
      const newMediaMs = parseTimeInput(input);
      if (newMediaMs === null) {
        window.alert('時刻の形式が正しくありません(例: 1:30 または 90)');
        return;
      }
      const now = Date.now();
      await appendEvent('seek', newMediaMs, user.uid);
      await updateDoc(sessionRef, {
        playbackAnchor: {
          mediaTimeMs: newMediaMs,
          clientAnchorAtMs: latestSession.currentState === 'playing' ? now : null,
          serverAt: serverTimestamp(),
        },
        updatedAt: serverTimestamp(),
      });
    }),
  );

  document.getElementById('btn-end').addEventListener(
    'click',
    wrap('終了に失敗しました', async () => {
      const mediaMs = currentMediaTimeMsNow();
      await appendEvent('end', mediaMs, user.uid);
      await updateDoc(sessionRef, {
        currentState: 'ended',
        status: 'ended',
        reactionsOpen: false,
        updatedAt: serverTimestamp(),
      });
    }),
  );
});

function parseTimeInput(input) {
  const trimmed = input.trim();
  if (/^\d+$/.test(trimmed)) {
    return parseInt(trimmed, 10) * 1000;
  }
  const m = trimmed.match(/^(\d+):(\d{1,2})$/);
  if (m) {
    return (parseInt(m[1], 10) * 60 + parseInt(m[2], 10)) * 1000;
  }
  return null;
}
