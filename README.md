# ①課題名
観客リアクション分析SaaS(プロトタイプ)

## ②課題内容(どんな作品か)
- 映画館・映画祭・制作会社・映画学校向けに、上映中の観客の反応を収集・可視化するマルチテナントSaaSのプロトタイプ
- 観客はアカウント登録不要でQRコード/URLからアクセスし、「好き」「退屈」「わからない」の3種類のボタンを上映中の好きなタイミングでタップする
- 運営者はコントローラー画面から上映の開始・一時停止・再開・シーク・終了を手動で操作し、各タップがどの再生位置(メディア時刻)で行われたかを記録する
- 分析画面では、反応を再生位置のタイムライン上に集計して表示する(小標本注意・常設の解釈注記つき)
- ビルド不要のプレーンHTML + JavaScript(Firebase JS SDK v10、CDN経由)構成で、Firebase無料(Spark)プランの範囲(Authentication + Firestore + Hosting)のみで動作する。Cloud Functionsは使用していない

## ③アプリのデプロイURL
https://test01-dabfa.web.app/


## ④アプリのログイン用IDまたはPassword(ある場合)
- スタッフ用のログインアカウントはFirebase Consoleの Authentication → Users で個別に作成する運用(アプリ内にサインアップ画面はなし)
- 観客側(参加者)はID/PWともに不要(匿名認証)

## ⑤工夫した点・こだわった点
- Cloud Functionsを使わず、Firestore Security Rulesのみでテナント(組織)分離とロール制御を実装している(無料プランで完結させるための設計)
- 参加トークンのハッシュ照合ができない制約を踏まえ、観客の書き込みは「匿名認証 + 推測困難なセッションIDを知っていること」で許可する簡易モデルに設計し直した
- 上映の再生位置は「アンカー(基準時刻+基準メディア時刻)+経過時間」で算出する、追記専用のイベントソーシング方式を採用し、過去の操作履歴を書き換えない設計にした
- 複数組織を横断して「自分の所属組織」を検索する機能で、Firestoreのcollection groupクエリが「クエリのwhere条件とルール条件が同じフィールドを参照していないと安全性を証明できず拒否される」という仕様に当たったため、ルールをフィールド参照ベースに設計し直した
- APIキーを含む実際のFirebase設定値は `firebase-config.js` に分離し、`.gitignore` でGit管理対象外にしている(リポジトリには雛形の `firebase-config.sample.js` のみを含める)

## ⑥難しかった点・次回トライしたいこと(又は機能)
- Cloud Functionsが使えないため、参加トークンの正式なハッシュ照合、CSV出力の監査ログ・行数上限、保持期間の自動削除ジョブなどサーバー側でしか安全に実装できない機能は見送っている(詳細は [docs/open-questions.md](docs/open-questions.md) 参照)
- ロールは現状 `owner` のみ実装で、仕様で定義されている6ロール(admin/facilitator/analyst/creator_viewer/platform_operator等)の細分化は未実装
- 集計は分析画面を開くたびにクライアント側で全件再計算しており、件数が多くなった場合の事前集計の仕組みが必要
- 本番運用する場合は、学習用と共用しているFirebaseプロジェクトから専用のdev/staging/prodプロジェクトへ分離したい

## ⑦フリー項目(感想、シェアしたいこと等なんでも)
- 元になった開発仕様書: 観客リアクション分析SaaS 開発仕様書(社内ドキュメント)
- セットアップ手順・画面構成・データモデルの詳細は本READMEの後半、および [docs/open-questions.md](docs/open-questions.md) を参照

---

## セットアップ

使用するFirebaseプロジェクトで以下を設定してください。

1. **Authentication** → Sign-in method で「メール/パスワード」と「匿名」を有効化
2. **Authentication** → Users タブで、スタッフ用アカウントを手動追加(招待制)
3. **Cloud Firestore** を本番環境モードで作成(リージョンは任意。迷ったら `asia-northeast1`)

```bash
npm install
cp public/js/firebase-config.sample.js public/js/firebase-config.js
# firebase-config.js を編集し、Firebase Console → プロジェクト設定 → 全般 → マイアプリ の値を入力する

npx firebase login
npx firebase use <your-project-id>
npx firebase deploy --only firestore:rules,firestore:indexes
```

## ローカルで確認する

```bash
npx firebase emulators:start --only hosting
```

スマートフォンなど別端末からQRコード経由で参加テストをする場合は、`firebase.json` の `emulators.hosting.host` を `0.0.0.0` にし、Macと同じWiFiに接続した端末から `http://<MacのLAN IP>:5000/` でアクセスしてください。

## デプロイ

**デプロイは実環境への反映を伴うため、実行前に内容を確認してください。**

```bash
npx firebase deploy --only firestore:rules
npx firebase deploy --only hosting
```

## 画面構成

| ファイル | 役割 |
|---|---|
| `public/index.html` | トップページ |
| `public/login.html` | スタッフログイン(メール/パスワード) |
| `public/dashboard.html` | 組織の作成・切り替え、上映(セッション)作成/一覧 |
| `public/controller.html?org=...&session=...` | 上映コントローラー(開始/一時停止/再開/シーク/終了、QR表示) |
| `public/join.html?org=...&session=...` | 観客参加画面(匿名ログイン、同意、3ボタン反応) |
| `public/analysis.html?org=...&session=...` | 分析画面(タイムライン集計、CSVダウンロード) |

## データモデル(Firestore)

```
organizations/{orgId}
organizations/{orgId}/members/{uid}
organizations/{orgId}/sessions/{sessionId}
organizations/{orgId}/sessions/{sessionId}/playbackEvents/{eventId}
organizations/{orgId}/sessions/{sessionId}/participants/{uid}
organizations/{orgId}/sessions/{sessionId}/reactions/{reactionId}
```

反応カテゴリは `like`(好き)/ `bored`(退屈)/ `unclear`(わからない)の3種固定です。

## セキュリティ

認可は `firestore.rules` のみで行っています(Cloud Functionsなし)。テナント(組織)をまたいだアクセスは拒否されますが、
サーバー側二重検証や参加トークンのハッシュ照合など、仕様上は必要とされる一部の機能は実装していません。詳細は
[docs/open-questions.md](docs/open-questions.md) を参照してください。
