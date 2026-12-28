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

## 実測（是正前、2026-12-28）
実コントローラを直接呼び、limit/offset に `2`,`0`,`-5`,`2.9`,`999999`,`100000000000000000000`,`1e999`,`Infinity`,`NaN`,`abc`,`2abc`,空文字を入れて 108 ケースを実測した。主な差異:

- `limit=0`: monitoring の2箇所は 1 だが、moderation/analytics の4箇所は既定値（50または10）へ化ける。
- `limit/offset=1e999`: 6箇所すべて parseInt の prefix 解釈で 1 になり、共通正規化の期待（非 finite として既定値）とずれる。
- `limit/offset=2abc`: 6箇所すべて prefix 解釈で 2 になり、共通正規化の期待（既定値）とずれる。
- `offset=100000000000000000000`: monitoring.getAlerts と moderation.getHeldMessages は SQLite バインドで 500。monitoring.getLogs は SQL を使わず 200 で巨大 offset を返す。

次の段: 既存回帰テストファイルに先に落ちるテストを追加し、共通 `normalizePaginationInteger` と repo 既存の SQLite offset バインド方針へ揃える。

## 是正と回帰テスト（2026-12-28）
- テスト追加後・実装修正前: 対象4ファイルを `npx jest ... --runInBand` で実行し、43件中21件失敗（期待どおり修正前に落ちることを確認）。
- 実装: 6箇所の手書き clamp を `normalizePaginationInteger` へ置換。SQLに渡す巨大 finite offset は、repo 既存の usersController と同じく応答上の offset を保持しつつバインド値だけ `Number.MAX_SAFE_INTEGER` 以下へ制限（monitoring.getAlerts / moderation.getHeldMessages）。
- 修正後: 同4ファイル 43/43 合格。是正後の108ケース実測では共通正規化との差異 0、非200/ next error 0。

次の段: バックエンド全走 `cd backend && npx jest`。

## 全走結果（2026-12-28）
`cd backend && npx jest` 完走: 82/82 suites passed、925/925 tests passed、skip 0、exit 0。Jest は既存の timer 系 open handle を3件報告したが失敗ではない。対象3コントローラの eslint は error 0（既存 warning のみ）。

テスト件数の増加に伴い、repo の規約どおり README.md / docs/AI_AGENT_HANDBOOK.md の backend 件数を 82 suites・925 tests・2026-12-28 時点へ同期した（PR #15 分を含む現行実測値）。

状態: 実装・検証完了。REPORT.md 作成へ進む。
