import { db, auth, serverTimestamp, signOut } from './firebase-init.js';
import { requireStaffAuth } from './auth-guard.js';
import {
  collection,
  collectionGroup,
  doc,
  getDoc,
  writeBatch,
  addDoc,
  getDocs,
  query,
  where,
  orderBy,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

const sessionsSection = document.getElementById('sessions-section');
const sessionListEl = document.getElementById('session-list');
const currentOrgNameEl = document.getElementById('current-org-name');
const errorBannerEl = document.getElementById('error-banner');
const orgSelectEl = document.getElementById('org-select');

let currentUser = null;
let currentOrgId = null;

function showError(message, err) {
  console.error(message, err);
  if (errorBannerEl) {
    errorBannerEl.style.display = 'block';
    errorBannerEl.textContent = err ? `${message}: ${err.code || err.message || err}` : message;
  } else {
    window.alert(err ? `${message}: ${err.code || err.message || err}` : message);
  }
}

document.getElementById('btn-logout').addEventListener('click', async () => {
  await signOut(auth);
  window.location.href = 'login.html';
});

// 自分がmemberになっている全組織を collectionGroup クエリで横断検索する
async function fetchMyOrganizations() {
  const membersQuery = query(collectionGroup(db, 'members'), where('uid', '==', currentUser.uid));
  const snap = await getDocs(membersQuery);
  const orgs = [];
  for (const memberDoc of snap.docs) {
    // パスは organizations/{orgId}/members/{uid}
    const orgId = memberDoc.ref.parent.parent.id;
    const orgSnap = await getDoc(doc(db, 'organizations', orgId));
    orgs.push({ id: orgId, name: orgSnap.data()?.name || orgId });
  }
  return orgs;
}

async function populateOrgSelect() {
  const orgs = await fetchMyOrganizations();
  if (orgs.length === 0) {
    orgSelectEl.innerHTML = '<option value="">(まだ組織がありません)</option>';
    sessionsSection.style.display = 'none';
    currentOrgId = null;
    return;
  }
  const savedOrgId = localStorage.getItem('currentOrgId');
  const selected = orgs.find((o) => o.id === savedOrgId) ? savedOrgId : orgs[0].id;
  orgSelectEl.innerHTML = orgs
    .map((o) => `<option value="${o.id}">${escapeHtml(o.name)}</option>`)
    .join('');
  orgSelectEl.value = selected;
  await selectOrg(selected, orgs);
}

async function selectOrg(orgId, orgsCache) {
  currentOrgId = orgId;
  localStorage.setItem('currentOrgId', orgId);
  const org = orgsCache?.find((o) => o.id === orgId);
  currentOrgNameEl.textContent = org ? org.name : orgId;
  sessionsSection.style.display = 'block';
  await loadSessions();
}

orgSelectEl.addEventListener('change', async () => {
  try {
    const orgs = await fetchMyOrganizations();
    await selectOrg(orgSelectEl.value, orgs);
  } catch (err) {
    showError('組織の切り替えに失敗しました', err);
  }
});

document.getElementById('btn-create-org').addEventListener('click', async () => {
  errorBannerEl && (errorBannerEl.style.display = 'none');
  const name = document.getElementById('org-name').value.trim();
  if (!name) {
    showError('組織名を入力してください');
    return;
  }
  if (!currentUser) {
    showError('ログイン状態の確認が完了していません。ページを再読み込みしてください。');
    return;
  }
  try {
    const orgRef = doc(collection(db, 'organizations'));
    const batch = writeBatch(db);
    batch.set(orgRef, {
      name,
      ownerUid: currentUser.uid,
      createdAt: serverTimestamp(),
      schemaVersion: 1,
    });
    batch.set(doc(db, 'organizations', orgRef.id, 'members', currentUser.uid), {
      uid: currentUser.uid,
      role: 'owner',
      status: 'active',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    localStorage.setItem('currentOrgId', orgRef.id);
    document.getElementById('org-name').value = '';
    await populateOrgSelect();
  } catch (err) {
    showError('組織の作成に失敗しました', err);
  }
});

async function loadSessions() {
  sessionListEl.innerHTML = '読み込み中...';
  const sessionsRef = collection(db, 'organizations', currentOrgId, 'sessions');
  const snap = await getDocs(query(sessionsRef, orderBy('createdAt', 'desc')));
  if (snap.empty) {
    sessionListEl.innerHTML = '<p>まだ上映がありません。</p>';
    return;
  }
  const rows = [];
  snap.forEach((d) => {
    const s = d.data();
    rows.push(`
      <div class="card">
        <strong>${escapeHtml(s.filmTitle)}</strong>(${escapeHtml(s.versionLabel || '')})
        <span class="status-pill">${escapeHtml(s.status)}</span>
        <div class="link-list">
          <a href="controller.html?org=${currentOrgId}&session=${d.id}" target="_blank" rel="noopener">コントローラーを開く(別タブ)</a>
          <a href="analysis.html?org=${currentOrgId}&session=${d.id}" target="_blank" rel="noopener">分析画面を開く(別タブ)</a>
        </div>
      </div>
    `);
  });
  sessionListEl.innerHTML = rows.join('');
}

document.getElementById('btn-create-session').addEventListener('click', async () => {
  errorBannerEl && (errorBannerEl.style.display = 'none');
  if (!currentOrgId) {
    showError('先に組織を作成してください');
    return;
  }
  const filmTitle = document.getElementById('film-title').value.trim();
  const versionLabel = document.getElementById('version-label').value.trim();
  const venueLabel = document.getElementById('venue-label').value.trim();
  if (!filmTitle) {
    showError('作品タイトルを入力してください');
    return;
  }
  try {
    const sessionsRef = collection(db, 'organizations', currentOrgId, 'sessions');
    await addDoc(sessionsRef, {
      filmTitle,
      versionLabel,
      venueLabel: venueLabel || null,
      status: 'waiting',
      reactionsOpen: false,
      currentState: 'idle',
      playbackAnchor: { mediaTimeMs: 0, clientAnchorAtMs: null, serverAt: null },
      bucketWidthMs: 10000,
      createdBy: currentUser.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      schemaVersion: 1,
    });
    document.getElementById('film-title').value = '';
    document.getElementById('version-label').value = '';
    document.getElementById('venue-label').value = '';
    await loadSessions();
  } catch (err) {
    showError('上映の作成に失敗しました', err);
  }
});

function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[c]);
}

requireStaffAuth().then((user) => {
  currentUser = user;
  populateOrgSelect().catch((err) => showError('組織情報の読み込みに失敗しました', err));
});
