# LANE-CHECKPOINT — runner clamp 1228

状態: 進行中（対象特定済み、これから実測）

## 入力・起点
- ブランチ: `lane/runner-clamp-1228`
- 起点コミット: `10ab2744720c02e7d5f75e297060ba11eb0362e6`（master と同一）
- 検証入口: `FEATURE-MAP.md`「## 4. 確かめ方」を確認済み。バックエンド全走は `cd backend && npx jest`。

## 対象 clamp（grep で特定）
正の列挙の範囲で、`Math.min/Math.max/parseInt` を grep し、外部クエリ入力を手書き正規化している次の 6 箇所を対象に固定した。

1. `backend/src/controllers/monitoringController.js` `getLogs`: `limit` 既定100・範囲1–500、`offset` 既定0・下限0
2. `backend/src/controllers/monitoringController.js` `getAlerts`: `limit` 既定50・範囲1–200、`offset` 既定0・下限0
3. `backend/src/controllers/moderationController.js` `getHeldMessages`: `limit` 既定50・範囲1–200、`offset` 既定0・下限0
4. `backend/src/controllers/analyticsController.js` `getModerationActions`: `limit` 既定50・範囲1–200
5. `backend/src/controllers/analyticsController.js` `getHistory`: `limit` 既定50・範囲1–200
6. `backend/src/controllers/analyticsController.js` `getRanking`: `limit` 既定10・範囲1–100

比較基準: `backend/src/utils/pagination.js` の `normalizePaginationInteger`（PR #15 系の共通正規化。非 finite は既定値、有限値は trunc 後に上下限へ clamp）。

## 回帰テスト候補（新規ファイルは作らず既存へ追加する予定）
- monitoring: `backend/tests/controllers/monitoringQueryGuards.test.js`、必要に応じて `backend/tests/controllers/monitoringLogs.test.js`
- moderation: `backend/tests/integration/heldMessages.test.js`
- analytics: `backend/tests/api/moderationActions.test.js`、`backend/tests/controllers/analyticsController.test.js`

## 新規ファイル gate の確認
`backend/jest.config.js` の testMatch は `**/tests/**/*.test.js` の自動 discover。テストファイル名の中央マニフェストや「追加ファイルの記載」を要求する gate は grep で見つからなかった。TESTING_GUIDE/docs には代表的なテスト名の記述があるが、全テストファイルの索引ではない。

## 次の段
実コントローラを境界入力で呼び、是正前の実測表を作る。
