// アプリ全体で共有する定数・設定値・ヘルパー関数。
// 値の意味は観客リアクション分析SaaS仕様書を参照。未決事項は docs/open-questions.md に記載。

// 反応カテゴリはこの3種で固定。追加・変更しない(感情分析/評価点/嫌いカテゴリは導入しない)。
export const REACTION_CATEGORIES = ['like', 'bored', 'unclear'];
export const REACTION_LABELS = {
  like: '好き',
  bored: '退屈',
  unclear: 'わからない',
};

export const PLAYBACK_EVENT_TYPES = ['start', 'pause', 'resume', 'seek', 'end', 'reopen'];

// 実装時に設定化する値(仕様書より)。すべてプレースホルダ。本番導入前に要確認。
export const DEFAULT_CONFIG = {
  reactionBucketWidthMs: 10_000, // TODO(open-question): 既定10秒。顧客要件で30/60秒に切替可能にする
  syncQualityThresholdMs: 2000, // TODO(open-question): 初期±2秒。試験結果で調整
  smallCellSuppressionCount: 5, // TODO(open-question): 少数セル抑制の閾値(人数未満は表示を抑制)
  anonymousTokenNoticeOnly: true, // 本プロトタイプでは参加トークンのハッシュ照合をCallable Functionsで行わず、
  // Firestore匿名認証のuid + 長いランダムなセッションIDの組み合わせを「知っている」ことを
  // 参加権限の代わりとする簡略モデル。TODO(open-question): 本番相当のセキュリティが必要なら
  // Blazeプランに移行しCloud Functionsでトークンハッシュ照合を行う設計に戻すこと。
};

// メディア時刻(ミリ秒)の計算: アンカー + 経過時間 * 再生速度。MVPでは再生速度は1.0固定。
export function computeMediaTimeMs(session, nowMs) {
  if (!session) return null;
  const { currentState, playbackAnchor } = session;
  if (!playbackAnchor) return session.currentMediaTimeMs ?? 0;
  if (currentState !== 'playing') {
    return playbackAnchor.mediaTimeMs ?? 0;
  }
  const elapsed = nowMs - playbackAnchor.clientAnchorAtMs;
  return (playbackAnchor.mediaTimeMs ?? 0) + Math.max(0, elapsed);
}

// タイムラインのバケット開始位置を算出
export function bucketStart(mediaTimeMs, bucketWidthMs) {
  return Math.floor(mediaTimeMs / bucketWidthMs) * bucketWidthMs;
}

// 二重送信防止用の idempotency key(簡易実装: ブラウザのランダム値)
export function generateIdempotencyKey() {
  if (window.crypto && window.crypto.randomUUID) {
    return window.crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

// 常設の解釈上の注意書き(分析画面・エクスポートに必ず表示する)
export const INTERPRETATION_NOTICE =
  '本結果は参加者が任意に投稿した反応の集計です。全観客を代表するとは限らず、' +
  '感情や作品品質を直接測定するものではありません。同期誤差や上映環境の差が結果に影響する場合があります。';

export const PARTICIPANT_NOTICE =
  '上映中に感じたことに近いボタンを、任意のタイミングで押してください。' +
  '「好き」「退屈」「わからない」は個人のその瞬間の反応です。参加は任意で、名前は登録しません。';

export function formatMs(ms) {
  const totalSec = Math.floor(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
