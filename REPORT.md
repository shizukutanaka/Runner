# REPORT — runner-parseint-controllers

状態: 完了
日付: 2026-12-15
ブランチ: `lane/runner-parseint-controllers`
起点: `master b9a4295`

## 概要

- `usersController.listUsers` に残っていた旧形式の `parseInt(...) || default` 正規化を、既に是正済みのユーザー履歴系3箇所と同じ explicit-NaN + clamp 契約へ統一した。
- `commentsController` 側の数値解釈は、外部 HTTP 経路ではルートの Joi バリデーションが先に不正値を拒否することを実測した。コントローラ内に生の `parseInt` / 弱い `Number` 正規化は残るが、API 到達不能であるため本レーンではプローブ結果を回帰テストで固定し、本番コードは変更しなかった。
- 応答形式・応答キー・既定値・有効入力の意味論は変更していない。変更があるのは `GET /api/users` の範囲外入力 `limit=0` で、既存契約どおり下限1へ clamp される。

## 対象箇所の列挙と到達可能性の実測

| 箇所 | 外部経路と防御 | 実測 | 対応 |
|---|---|---|---|
| `usersController.js` `listUsers`（現在58-61行） | `GET /api/users`。ルートに query validation はなく、コントローラへ到達する | 修正前、negative / NaN / oversized は旧式でも clamp されたが、`limit=0` だけ falsy 判定により default 50 へフォールバックし、是正済み契約の下限1と不一致だった | 修正 |
| `usersController.js` `getUserTimeoutHistory`（588-591行） | `GET /api/users/:id/timeout-history` | valid / negative / NaN / oversized の4プローブすべて既存契約どおり | 既に是正済み。未変更 |
| `usersController.js` `getAllActiveTimeouts`（632-635行） | `GET /api/users/timeouts/active` | 同上 | 既に是正済み。未変更 |
| `usersController.js` `getUserChannelActivity`（724-727行） | `GET /api/users/:id/channel-activity` | 同上 | 既に是正済み。未変更 |
| `commentsController.js` `getComments`（320-321行） | `GET /api/comments` は `validate({ query: commentSchema.list })` 経由。`limit` は integer 1..200、`offset` は integer 0以上 | valid入力は200。negative / NaN / oversized / zero はすべてコントローラ到達前に400 | 到達不能のため本番コード未変更。回帰テスト追加 |
| `commentsController.js` `getCommentVisibilityHistory`（1534,1551-1552行） | `GET /api/comments/:id/visibility/history` は `commentActionSchema.pagination` 経由。`limit` は integer 1..100、`offset` は integer 0以上 | valid入力は200。negative / NaN / oversized はすべてコントローラ到達前に400 | 到達不能のため本番コード未変更。既存回帰テストで固定済み |
| `commentsController.js` `getRejectionScore`（211-215行） | リクエスト入力ではなく環境変数 `MODERATION_REJECTION_SCORE` の解釈 | finite かつ0以上のみ採用し、不正時は60へフォールバックする既存ガードあり | レーン対象外。未変更 |

## 是正内容と根拠

### `GET /api/users`

`listUsers` は以前から上限200・下限方向の clamp を持っていたが、`parseInt(limit, 10) || 50` のため `0` を「値なし」と誤認して default 50 にしていた。既に是正済みの3箇所は、NaN のみ default へフォールバックし、数値として解釈できる範囲外値は clamp する。

そこで同じ契約へ統一した。

- NaN-producing string: default（limit 50、offset 0）
- limit の数値範囲: 1..200 へ clamp（したがって `0` は1）
- offset の数値範囲: 0以上へ clamp
- valid入力: 変更なし
- response shape / key: 変更なし

### 回帰テスト

`backend/tests/api/runnerParseIntGuards.test.js` に10件追加した。

- `GET /api/users` 5件: valid、negative、NaN、oversized、zero
- `GET /api/comments` 5件: valid、negative、NaN、oversized、zero

`GET /api/comments/:id/visibility/history` のプローブ4件は既に存在していたため重複追加はしなかった。

### ドキュメント

テスト数を記録している `README.md` と `docs/AI_AGENT_HANDBOOK.md` のベースラインを857件から867件へ更新した。スイート数は79のまま。

## 実測した検証

実行環境: CLI の通常実行環境。追加のホスト権限要求やホスト実行への切り替えは不要だった。`backend/node_modules` が消えていたため、まず `backend/` で `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm ci --no-audit --no-fund` を実行して依存関係を復旧した（deprecated警告のみ）。

| コマンド | 結果 |
|---|---|
| 修正前プローブ: `cd backend && node node_modules/jest/bin/jest.js tests/api/runnerParseIntGuards.test.js --runInBand --silent` | 26件中25件合格・1件失敗。失敗は `GET /api/users?limit=0` が期待する下限1ではなく default 50 で3件返したことを確認 |
| 修正後対象テスト: 同上 | **1スイート合格 / 26 tests passed / 26 total / 0 failed** |
| 全走: `cd backend && node node_modules/jest/bin/jest.js --silent` | **79スイート合格 / 867 tests passed / 867 total / 0 failed / skip 0**。終了コード0、143.869秒 |
| lint: `cd backend && npm run lint -- --quiet` | 合格（終了コード0） |
| whitespace: `git diff --check` | 合格（終了コード0） |

全走では Jest が `monitoringService` と `errorHandler` の interval に関する open-handle警告4件を出力した。テスト失敗ではなく終了コードは0であり、警告箇所は今回変更した `listUsers` / 追加テストではない。

## 未検証事項

- ルートの Joi バリデーションを bypass して `commentsController` を直接呼ぶ内部的経路では、`getComments` / `getCommentVisibilityHistory` の防御は依然として弱いまたは生の `parseInt` のままである。HTTP API としての到達不能は回帰テストで固定したが、直接呼び出しまで hardened であることは検証していないし、本レーンでは変更しなかった。
- open-handle警告4件の根本原因は調査していない。今回の対象外であり、失敗ではない。
- 実デプロイ環境、外部プラットフォーム連携、frontend の挙動は検証していない（今回の変更は backend の入力解釈と backend API テストのみ）。

## ループへの還元

- `commentsController` の生 `parseInt` 系を次の next_focus へ再度投入する場合は、先にルート validation を確認すること。少なくとも現在の HTTP 経路では `GET /api/comments` と `GET /api/comments/:id/visibility/history` の不正な limit/offset は到達前に400であり、これは回帰テストで固定された。
- 今後の数値入力レーンは、コントローラ内の文字列だけで「脆弱」と判断せず、ルート・共通ミドルウェア・スキーマの順に到達可能性をプローブすると無駄な修正を避けられる。
- 直接呼び出しへの defense-in-depth まで求めるなら、個別修正ではなく共通 pagination parser helper の導入可否を別レーンの設計論題にするのがよい。今回は既存契約の統一が目的であり、大規模化を避けた。

## 選ばなかった案と理由

1. **到達不能な commentsController も内部防御のため変更する案**  
   選ばなかった。不正入力は HTTP 経路で到達不能であることが実測でき、レーン指示の対立仮説では「プローブ結果を回帰テストで固定して閉じる」ことになっているため。到達不能コードまで直すと差分と審査範囲が増える。
2. **`GET /api/users` に Joi validation を追加して400を返す案**  
   選ばなかった。既存の是正済み users pagination は400ではなく default/clamp する契約であり、400化は応答意味論の変更になる。
3. **共通 pagination parser helper を新設する案**  
   選ばなかった。是正済み3箇所と同じ契約へ最小差分で揃えるのが本レーンの目的であり、横断リファクタは対象外の挙動まで広げる。
4. **`limit=0` の不一致を放置する案**  
   選ばなかった。実害の程度は小さいが、「既存の是正済み箇所と同じ契約への統一」というレーン目的に明示的に反し、追加プローブが差異を実測した。
