# Runner 機能地図（FEATURE-MAP）

YouTube & Twitch 統合ライブコメント管理システムの全機能・到達方法・識別子の地図。
値は 2026-12-12 時点の現行コード（master 285f508）から実測した。裏が取れていない数字は「未確認」と明記する。
原型の作成基準は `~/workspace/feature-map-rollout/STANDARD.md`（この repo 内には無い）。

構成: バックエンド（Express、`backend/src/`、SQLite）＋フロントエンド（React + Vite + MUI、`frontend/src/`）＋ WebSocket（`backend/src/ws.js`）。

## 1. 機能一覧

### 1.1 画面（フロントエンド）

| 機能 | 到達方法 | 識別子 | 備考 |
|---|---|---|---|
| ログイン | 初期表示（未認証時） | `frontend/src/components/Login.jsx`、`authView='login'`（`App.jsx`） | |
| 新規登録 | ログイン画面から切替 | `frontend/src/components/Register.jsx`、`authView='register'` | |
| ダッシュボード | ログイン後 | `frontend/src/components/Dashboard.js` | 以下6タブ。タブ id は `dashboard-tab-{index}`、パネル id は `dashboard-tabpanel-{index}` |
| タイムライン（コメント一覧・監視開始） | ダッシュボード タブ0 | `CommentTimeline.js`、`LiveChatWatchPanel.jsx` | 監視開始の入口は `LiveChatWatchPanel` のみ（`POST /api/youtube/watch` を呼ぶ） |
| モデレーター | ダッシュボード タブ1 | `ModeratorDashboard.js`、`TriageQueue.jsx`、`HeldMessagesQueue.jsx` | 保留メッセージ・トリアージ |
| ユーザー | ダッシュボード タブ2 | `UserPanel.js` | |
| 分析 | ダッシュボード タブ3 | `AnalyticsPanel.js`、`CommunityHealthWidget.jsx`、`CultureProfilePanel.jsx`、`ContextAnalysisPanel.jsx` | |
| 監視 | ダッシュボード タブ4 | `MonitoringDashboard.js`、`CriticalAlertsBanner.jsx` | |
| 設定 | ダッシュボード タブ5 | `SettingsPanel.js` | |
| 言語切替 | ヘッダー | `LanguageSwitcher.jsx`、`frontend/src/i18n.js`、`frontend/src/locales/` | |
| 接続状態表示 | ヘッダー | `ConnectionStatus.jsx`、`frontend/src/ws.js` | WebSocket 再接続 |

### 1.2 認証・アカウント API（`backend/src/routes/auth.js` ＋ `users.js`、マウントは `app.js`）

| 機能 | 入口 | 識別子 | 備考 |
|---|---|---|---|
| 登録・ログイン・ログアウト | `POST /api/users/register`、`/login`、`/logout` | `routes/auth.js`、`controllers/authController.js` | `/api/users` に auth と users の2ルーターが重なる |
| 自分の情報・トークン更新 | `GET /api/users/me`、`POST /api/users/refresh` | 同上 | JWT 有効期限 既定24時間（`JWT_EXPIRY`、`middleware/auth.js` の `TOKEN_EXPIRY`） |
| パスワード再設定・変更 | `POST /forgot-password`、`/reset-password`、`PUT /change-password` | 同上 | |
| 2要素認証 | `POST /enable-2fa`、`/verify-2fa` | 同上 | |
| アカウント管理（管理者） | `GET /api/users/accounts`、`PUT /api/users/accounts/:id/role` | 同上 | ロール階層: guest 0 ＜ user 1 ＜ analyst 2 ＜ moderator 3 ＜ admin 4（`ROLE_HIERARCHY`） |
| ユーザー詳細・履歴 | `GET /api/users/:id`、`PUT /api/users/:id`、`GET /:id/history`、`/:id/auth-history`、`/:id/channel-activity` | `routes/users.js`、`controllers/usersController.js` | |
| プロフィール編集 | `PUT /:id/profile-image`、`/bio`、`/language`、`/timezone`、`/subscription`、`/:id/notification-frequency`、`/:id/external-integration`、`/:id/security` | 同上 | |
| タイムアウト管理 | `POST/DELETE/GET /api/users/:id/timeout`、`GET /:id/timeout-history`、`GET /users/timeouts/active`、`POST /users/timeouts/cleanup` | 同上 | |

### 1.3 コメント API（`backend/src/routes/comments.js` → `/api/comments`、全経路 `authenticateToken` 必須）

| 機能 | 入口 | 識別子 | 備考 |
|---|---|---|---|
| 一覧・詳細 | `GET /api/comments/`、`GET /:id` | `controllers/commentsController.js` の `getComments`／`getComment` | 一覧の `limit` 既定50、`offset` 既定0 |
| 投稿・削除・編集 | `POST /`、`DELETE /:id`、`PUT /:id` | 同上 | コメント最大長 既定2000字（`MAX_COMMENT_LENGTH`、`config.js` の `maxCommentLength`） |
| 集計・自動応答 | `GET /summary`、`POST /auto-answer` | 同上 | |
| 装飾・固定 | `PUT /:id/avatar`、`/background`、`/highlight`、`/pin`、`/auto-archive`、`/external-share` | 同上 | |
| 編集履歴・可視性 | `GET /:id/edit-history`、`GET/PUT /:id/visibility`、`POST /visibility/batch`、`GET /:id/visibility/history`、`PUT /:id/notification-frequency` | `getEditHistory`、`getCommentVisibility` ほか | |

### 1.4 モデレーション API（`backend/src/routes/moderation.js` → `/api/moderation`）

| 機能 | 入口 | 識別子 | 備考 |
|---|---|---|---|
| モデレーション実行 | `POST /api/moderation/` | `controllers/moderationController.js`、`services/moderationService.js` | |
| 翻訳 | `POST /translation/translate`、`/translation/auto-translate` | 同上 | |
| AI モデレーション | `POST /ai-moderation/analyze`、`/ai-moderation/multi-analyze` | `services/openaiService.js` | 機能フラグ `ENABLE_AI_MODERATION`（既定 有効） |
| AI しきい値 | `GET/PUT /ai-threshold/comments/:id`、`PUT /ai-threshold/users/:id`、`POST /ai-threshold/batch` | 同上 | |
| 保留メッセージ | `GET /held-messages`、`GET /held-messages/stats`、`PUT /held-messages/:holdId`、`POST /held-messages/bulk` | `HeldMessagesQueue.jsx`（画面） | |

### 1.5 コミュニティインサイト API（`backend/src/routes/communityInsights.js` → `/api/insights`）

| 機能 | 入口 | 識別子（サービス） | 備考 |
|---|---|---|---|
| 感情伝播・炎上リスク | `GET /risk/:platform/:channelId`、`POST /ingest` | `services/emotionalContagionDetector.js` | 直近20件のセンチメント勾配から 0–100% でスコアリング（README 記載の設計値） |
| 健全性スコア | `GET /health-summary/:platform/:channelId`、`POST /health-score`、`POST /context-analysis` | `services/communityHealthService.js` | |
| クリエイター文化プロファイル | `GET/PUT /culture/:platform/:channelId`、`GET /culture-presets`、`POST /culture-adjust` | `services/creatorCultureService.js` | |
| 静かな離脱検知 | `GET /silent-departure/:platform/:channelId`、`POST /record-activity` | `services/silentDepartureDetector.js` | |
| モデレーター・トリアージ | `POST /triage` | `services/moderatorTriageService.js` | |
| レイド検知・防御 | `GET /raid-detection/:platform/:channelId`、`GET/DELETE /raid-defense/:platform/:channelId` | `services/raidDetector.js` | |

### 1.6 分析 API（`backend/src/routes/analytics.js` → `/api/analytics`）

`GET /stats`、`/graph`、`/period-stats`、`/user/:id`、`/comment/:id`、`/moderation`、`/export`、`POST /import`、`GET /history`、`/moderation-actions`、`POST /external`、`GET /usage`、`/peak`、`/trend`、`/ranking`、`/anomaly`（全16経路、`controllers/analyticsController.js`）。

### 1.7 通知 API（`backend/src/routes/notifications.js` → `/api/notifications`）

`GET /`、`POST /`、`PUT /read-all`、`DELETE /read`、`GET/PUT /settings`、`POST /test`、`DELETE /`、`PUT /:id/read`、`DELETE /:id`、`GET/PUT /users/:id/settings`（全12経路、`controllers/notificationsController.js`）。

### 1.8 設定 API（`backend/src/routes/settings.js` → `/api/settings`）

| 機能 | 入口 | 備考 |
|---|---|---|
| 版・規約・ヘルプ | `GET /version`、`/terms`、`/help` | |
| 設定の書き出し・取り込み | `GET /export`、`POST /import` | |
| ユーザー設定の取得・一括更新 | `GET/PUT /user/:userId` | |
| 個別設定（23経路） | `PUT /user/:userId/{theme, display, layout, notifications, default-language, timezone, admin-email, api-keys, external-integration, ui-custom, auto-backup, comment-max-length, auto-translation, pin-limit, auto-delete-time, auto-ng-word, individual-ai-threshold, user-theme, ban-reason, user-mute-duration, user-comment-color, comment-reaction, comment-tag}` | `controllers/settingsController.js` |
| コメント編集履歴 | `GET /comment-edit-history/:commentId` | |

### 1.9 プラットフォーム取り込み API

| 機能 | 入口 | 識別子 | 備考 |
|---|---|---|---|
| YouTube チャンネル・コメント取得 | `GET /api/youtube/channels/:channelId`、`GET /channels/:channelId/comments`、`GET /videos/:videoId/comments` | `routes/youtube.js`、`services/youtubeIngestionService.js` | 取得件数上限 既定100（`YOUTUBE_MAX_RESULTS`） |
| YouTube 監視開始・停止 | `POST /api/youtube/watch`、`GET /watch`、`DELETE /watch/:videoId` | 同上。画面側の唯一の入口は `LiveChatWatchPanel.jsx` | |
| Twitch 監視開始・停止 | `POST /api/twitch/watch`、`GET /watch`、`DELETE /watch/:broadcasterUserId` | `routes/twitch.js`、`services/twitchIngestionService.js` | 取得件数上限 既定50（`TWITCH_MAX_RESULTS`） |

### 1.10 監視・ヘルス（`backend/src/routes/monitoring.js` → `/api/monitoring`、＋ `app.js` 直付け）

| 機能 | 入口 | 識別子 | 備考 |
|---|---|---|---|
| 公開ヘルスチェック | `GET /health` | `app.js` の `healthCheckHandler` | 意図的に無認証。返すのは status と timestamp のみ |
| 詳細ヘルス・メトリクス | `GET /health/detailed`、`GET /metrics` | 同上 | 認証＋admin ロール必須（無認証だった旧仕様から変更済み） |
| システム・アプリ統計 | `GET /api/monitoring/system/stats`、`/app/stats`、`/metrics`、`/ai/costs` | `controllers/monitoringController.js`、`services/monitoringService.js` | |
| ログ取得 | `GET /api/monitoring/logs` | 同上 | `limit` 既定100、実効範囲 1–500（下限・上限ともクランプ） |
| アラート | `GET /alerts`、`PUT /alerts/:alertId/acknowledge` | 同上 | |
| 監視設定・個別チェック | `GET/PUT /settings`、`GET /health`、`/health/detailed`、`/health/check/:name`、`POST /metrics/reset` | 同上 | |

### 1.11 リアルタイム（WebSocket）

| 機能 | 入口 | 識別子 | 備考 |
|---|---|---|---|
| 接続・配信 | バックエンドと同一サーバー（`server.js` の `setupWebSocket(server, app)`） | `backend/src/ws.js`、`services/websocketScaling.js` | 配信メッセージ種別に `comment`、`notification` 等（`ws.js` 内の type 値） |
| 画面側受信 | `frontend/src/ws.js` | `ConnectionStatus.jsx` | |

### 1.12 運用・その他

| 機能 | 入口 | 識別子 | 備考 |
|---|---|---|---|
| 個人向け自動セットアップ | `./scripts/personal-setup.sh <preset>` | `scripts/personal-setup.sh` | プリセット: 既定 `highSecurity`（引数で切替。README 記載の他プリセット名は Balanced / Local-First）。.env 雛形とセキュリティ設定を生成 |
| 起動（本番系） | `backend/ecosystem.config.js`（pm2）、`docker-compose.yml` | `backend/src/server.js` が入口、ポート既定3000（`PORT`） | |
| バックアップ | サービス層 | `services/backupService.js`、設定は `PUT /api/settings/user/:userId/auto-backup` | |
| 監査ログ | サービス層 | `services/auditLog.js`、`services/advancedAuditLogService.js` | |
| キャッシュ | サービス層 | `services/cacheService.js`、`services/queryOptimizer.js` | |
| 暗号・APIキー | サービス層 | `services/encryptionService.js`、`middleware/auth.js` の `generateApiKey` | APIキー有効期限 既定365日 |

## 2. 核の流れ（最初の成功まで）

「最初の成功」= セットアップ後にログインし、YouTube ライブの監視を始めて、コメントがタイムラインに流れること。
操作数は README クイックスタートと画面構成から数えた**設計上の値**（実機での通し実測は未検証）。

| # | 手順 | 識別子・入口 |
|---|---|---|
| 1 | セットアップスクリプトを実行（1コマンド） | `./scripts/personal-setup.sh highSecurity` |
| 2 | APIキーを `backend/.env` に記入 | `YOUTUBE_API_KEY`、`TWITCH_CLIENT_ID`、`TWITCH_CLIENT_SECRET` |
| 3 | バックエンド起動（1コマンド） | `cd backend && npm start`（ポート既定3000） |
| 4 | フロントエンド起動（1コマンド） | `cd frontend && npm run dev`（vite。ポートは vite.config.js に明示指定なし＝未確認） |
| 5 | ブラウザで開き、新規登録 | `Register.jsx`（`POST /api/users/register`） |
| 6 | ログイン | `Login.jsx`（`POST /api/users/login`） |
| 7 | タイムラインタブで監視対象を指定して監視開始 | `LiveChatWatchPanel.jsx`（`POST /api/youtube/watch`） |
| 8 | コメントがタイムラインに表示される | `CommentTimeline.js`、WebSocket 配信（種別 `comment`） |

## 3. 上限と定数（`backend/src/config.js`、`app.js`、`middleware/auth.js` で実測）

| 項目 | 値 | 出典 |
|---|---|---|
| バックエンドのポート | 3000（`PORT` で変更可） | `config.js` |
| リクエスト本文の上限 | 1MB（JSON・urlencoded とも） | `app.js` の `express.json({ limit: '1mb' })` |
| リクエストタイムアウト | `config.security.requestTimeoutMs`（env 駆動、既定値は未確認） | `app.js` の `requestTimeout(...)` |
| コメント最大長 | 2000字（`MAX_COMMENT_LENGTH`） | `config.js` の `maxCommentLength` |
| コメント一覧のページング | `limit` 既定50、`offset` 既定0 | `commentsController.js` の `getComments` |
| ログ取得件数 | 既定100、実効 1–500 にクランプ | `monitoringController.js` の `getLogs`（285f508 で下限クランプ追加） |
| レート制限（全体） | 15分窓（900000ms）あたり general 300件 | `config.js` の `rateLimit.general` |
| レート制限（API） | 同窓あたり 100件（`RATE_LIMIT_MAX_REQUESTS`） | `config.js` の `rateLimit.api` |
| レート制限（厳格） | 15分窓あたり 20件（`RATE_LIMIT_STRICT_MAX`） | `config.js` の `rateLimit.strict` |
| レート制限の有効化 | 既定は本番環境のみ有効（`RATE_LIMIT_ENABLED` で上書き可） | `config.js` の `rateLimit.enabled` |
| JWT 有効期限 | 既定24時間（`JWT_EXPIRY`） | `middleware/auth.js` の `TOKEN_EXPIRY` |
| セッション有効期間 | 86400000ms（24時間、`SESSION_MAX_AGE`） | `config.js` |
| APIキー有効期限 | 既定365日 | `middleware/auth.js` の `generateApiKey` |
| YouTube 取得件数上限 | 100（`YOUTUBE_MAX_RESULTS`） | `config.js` |
| Twitch 取得件数上限 | 50（`TWITCH_MAX_RESULTS`） | `config.js` |
| ロール階層 | guest 0、user 1、analyst 2、moderator 3、admin 4 | `middleware/auth.js` の `ROLE_HIERARCHY` |
| 圧縮のしきい値 | 1024バイト | `app.js` の `compression({ threshold: 1024 })` |

## 4. 確かめ方

- **テスト全走（バックエンド）**: `cd backend && npx jest`（`npm test` はカバレッジ付き）。2026-12-12 の実測件数は本書の末尾ではなく台帳側で管理する（変更前後で比較すること）。
- **テスト（フロントエンド）**: `cd frontend && npx vitest run`（単体）、`npm run test:e2e`（Playwright、実ブラウザが必要）。
- **エンドポイントの数え直し**: `grep -oE "router\.(get|post|put|patch|delete)\('[^']*'" backend/src/routes/*.js` と `app.js` の `app.use('/api/...')` マウント表を突き合わせる。comments.js は複数行形式なので `sed -n` で経路文字列を別途拾う。
- **定数の数え直し**: `backend/src/config.js` の `process.env.X || 既定値` の形を grep する。
- **画面タブの数え直し**: `frontend/src/components/Dashboard.js` の `tabs` 配列（6件）と `dashboard-tab-{index}` の採番。
- **文書との整合**: `backend/tests/architecture/documentedEndpoints.test.js` が API_DOCUMENTATION.md と実装の整合を検査する（この地図の追加自体は対象外）。

## 5. 未確認・未検証

- 核の流れの操作数は設計上の値。実機（実 YouTube/Twitch アカウント＋APIキー）での通し実測は未検証。
- フロントエンド開発サーバーのポートは `vite.config.js` に明示指定が無く未確認（vite 既定に従う）。
- `config.security.requestTimeoutMs` の既定値は env 駆動部分の読み取りが浅く未確認。
- WebSocket の配信メッセージ種別は `comment`、`notification` を確認したが、全種別の網羅は未確認。
