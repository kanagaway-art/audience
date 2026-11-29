import { db } from './firebase-init.js';
import { requireStaffAuth } from './auth-guard.js';
import {
  REACTION_CATEGORIES,
  DEFAULT_CONFIG,
  bucketStart,
  formatMs,
  INTERPRETATION_NOTICE,
} from './common.js';
import {
  doc,
  getDoc,
  collection,
  getDocs,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

const params = new URLSearchParams(window.location.search);
const orgId = params.get('org');
const sessionId = params.get('session');

if (!orgId || !sessionId) {
  document.body.innerHTML = '<p>org / session パラメータが不正です。</p>';
  throw new Error('missing org/session param');
}

document.getElementById('interpretation-notice').textContent = INTERPRETATION_NOTICE;

let reactionsCache = [];

async function loadAnalysis() {
  const sessionSnap = await getDoc(doc(db, 'organizations', orgId, 'sessions', sessionId));
  const session = sessionSnap.data();
  document.getElementById('session-title').textContent =
    `${session.filmTitle || ''} ${session.versionLabel || ''}`;
  const bucketWidthMs = session.bucketWidthMs || DEFAULT_CONFIG.reactionBucketWidthMs;
  document.getElementById('bucket-width').textContent = String(bucketWidthMs / 1000);

  const participantsSnap = await getDocs(
    collection(db, 'organizations', orgId, 'sessions', sessionId, 'participants'),
  );
  const participantCount = participantsSnap.size;
  document.getElementById('participant-count').textContent = String(participantCount);

  const reactionsSnap = await getDocs(
    collection(db, 'organizations', orgId, 'sessions', sessionId, 'reactions'),
  );
  const reactions = [];
  reactionsSnap.forEach((d) => reactions.push({ id: d.id, ...d.data() }));
  reactionsCache = reactions;

  const validReactions = reactions.filter((r) => !r.withdrawnAt);
  document.getElementById('reaction-count').textContent = String(validReactions.length);

  const smallSampleEl = document.getElementById('small-sample-warning');
  if (participantCount > 0 && participantCount < DEFAULT_CONFIG.smallCellSuppressionCount) {
    smallSampleEl.style.display = 'block';
    smallSampleEl.textContent =
      `参加者数が${DEFAULT_CONFIG.smallCellSuppressionCount}人未満のため、割合表示は大きく振れる可能性があります。` +
      '反応イベント数は観客人数とは異なります(同じ参加者が複数回押すことがあります)。';
  }

  renderTimeline(validReactions, bucketWidthMs);
}

function renderTimeline(reactions, bucketWidthMs) {
  const buckets = new Map();
  let maxBucketMs = 0;
  for (const r of reactions) {
    const b = bucketStart(r.mediaTimeMs || 0, bucketWidthMs);
    maxBucketMs = Math.max(maxBucketMs, b);
    if (!buckets.has(b)) {
      buckets.set(b, { like: 0, bored: 0, unclear: 0 });
    }
    const entry = buckets.get(b);
    if (REACTION_CATEGORIES.includes(r.category)) {
      entry[r.category] += 1;
    }
  }

  const timelineEl = document.getElementById('timeline');
  timelineEl.innerHTML = '';
  if (buckets.size === 0) {
    timelineEl.innerHTML = '<p>まだ反応がありません。</p>';
    return;
  }

  const maxCount = Math.max(
    1,
    ...Array.from(buckets.values()).map((v) => v.like + v.bored + v.unclear),
  );

  for (let b = 0; b <= maxBucketMs; b += bucketWidthMs) {
    const entry = buckets.get(b) || { like: 0, bored: 0, unclear: 0 };
    const total = entry.like + entry.bored + entry.unclear;
    const row = document.createElement('div');
    row.className = 'bar-row';
    row.innerHTML = `
      <span style="width: 56px;">${formatMs(b)}</span>
      <div class="bar-track">
        <div class="bar-like" style="width:${(entry.like / maxCount) * 100}%"></div>
        <div class="bar-bored" style="width:${(entry.bored / maxCount) * 100}%"></div>
        <div class="bar-unclear" style="width:${(entry.unclear / maxCount) * 100}%"></div>
      </div>
      <span style="width: 32px; text-align:right;">${total}</span>
    `;
    timelineEl.appendChild(row);
  }
}

// CSV Injection対策: セル先頭が =,+,-,@ または タブ/改行の場合は先頭にシングルクォートを付与して無害化
function sanitizeCsvCell(value) {
  const str = String(value ?? '');
  if (/^[=+\-@\t\r\n]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

function toCsvField(value) {
  const sanitized = sanitizeCsvCell(value);
  if (/[",\n]/.test(sanitized)) {
    return `"${sanitized.replace(/"/g, '""')}"`;
  }
  return sanitized;
}

function toIsoUtc(ms) {
  if (!ms) return '';
  return new Date(ms).toISOString();
}

document.getElementById('btn-export-csv').addEventListener('click', () => {
  const header = [
    'session_id',
    'reaction_id',
    'category',
    'media_time_ms',
    'client_event_time',
    'sync_quality',
    'is_withdrawn',
  ];
  const lines = [header.join(',')];
  for (const r of reactionsCache) {
    lines.push(
      [
        toCsvField(sessionId),
        toCsvField(r.id),
        toCsvField(r.category),
        toCsvField(r.mediaTimeMs),
        toCsvField(toIsoUtc(r.clientEventAt)),
        toCsvField(r.syncQuality),
        toCsvField(Boolean(r.withdrawnAt)),
      ].join(','),
    );
  }
  const csvContent = '﻿' + lines.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `reactions_${sessionId}.csv`;
  a.click();
  URL.revokeObjectURL(url);
});

requireStaffAuth().then(() => {
  loadAnalysis();
});
