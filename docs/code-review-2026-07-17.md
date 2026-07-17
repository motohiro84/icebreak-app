# コードレビュー（2026-07-17）

全ソースコード（約30ファイル）のレビュー結果と改善提案。

## 総評

設計品質はかなり高い。フェーズ管理をDBの部分ユニークインデックスで保証、発表前のネタバレをDTO層で遮断（テストあり）、ワーク回答の楽観ロックなど、リアルタイム進行アプリの勘所を押さえている。一方で、開発基盤に穴（ESLint破損）があり、サーバー側の細かいバグが数件ある。

### 検証結果

| チェック | 結果 |
|---|---|
| `pnpm typecheck` | ✅ パス |
| `pnpm test` | ✅ 8件パス |
| `pnpm lint` | ❌ 起動すらしない（下記参照） |

---

## 🔴 すぐ直すべき問題

### 1. ESLintが壊れている（lintが一度も効いていない可能性）

`eslint-plugin-react-hooks` が見つからずESLintが起動しない。pnpmは依存を厳格に分離するため、`eslint-config-next` が要求するプラグインを明示的にインストールする必要がある。

```
pnpm add -D eslint-plugin-react-hooks
```

React Hooksの誤用検出が効いていない状態なので優先度高。

### 2. 「誰の回答？」で回答収集中に全回答がAPIから見える

`src/lib/room-service.ts` の `buildQuestionView`（480行付近）で `base.answers` がフェーズを問わず含まれるため、`collecting_answers` 中でも他人の回答テキスト（匿名）がAPIレスポンスに載る。UIには表示されないが、開発者ツールを開けば推理開始前に全回答を読める。DTOで作者を隠している設計意図に合わせ、`guessing` 以降のフェーズに限定するべき。

```ts
if (["guessing", "closed", "revealed"].includes(q.phase)) {
  base.answers = answerRows.map(...);
}
```

### 3. ワーク回答の「初回同時保存」で黙って上書きされる

`src/lib/room-service.ts` の `submitAnswer`（228行付近）の競合チェックは `expectedVersion !== undefined` のときだけ発動する。まだ回答が無い状態で2人が同時に書き始めると、両者とも `expectedVersion: undefined` で送信するため、後勝ちで先の人の入力が消える（ポーリングが間に合えばクライアント側で検知されるが、2〜5秒の窓がある）。

**修正案:** `expectedVersion === undefined` を「既存回答なしを期待」と解釈し、`old` が存在したら競合エラーにする。

### 4. DBの生エラーメッセージがユーザーに表示される

`src/lib/http.ts` の `apiError` は任意の `Error.message` をそのまま返すため、例えば管理画面で重複名のメンバーを追加すると `duplicate key value violates unique constraint...` が画面に出る。

**修正案:** 業務エラー用のクラス（例 `AppError`）を作り、それ以外は「処理に失敗しました」+ ステータス500に落とす。ついでに `message.includes("権限")` での403判定も、エラークラスにステータスを持たせれば解消できる。

### 5. CSVエクスポートの数式インジェクション

`src/app/api/admin/export/route.ts` の `csv()` は引用符のエスケープのみで、回答テキストに `=HYPERLINK(...)` 等を入れられるとExcelで開いた際に数式として実行される。

**修正案:** `=` `+` `-` `@` で始まるセルには `'` を前置する。

---

## 🟡 気になる点（余裕があれば）

- **GETに副作用がある**: ルームページ/APIのGETで自動参加・期限切れ処理・lastSeenAt更新が走る（`src/app/api/rooms/[id]/route.ts`）。ノールック参加はプロダクト判断として理解できるが、Next.jsのLinkプリフェッチやボットのアクセスで意図せず「参加」が記録されるリスクがある。参加を明示的なPOSTに分けるのが理想。
- **`answers.version` をシャッフル順として上書き**（`room-service.ts` の `advanceQuestion`、266行付近）: 動くが、versionカラムの意味が二重になっている。`displayOrder` カラムを足す方が事故りにくい。
- **`advanceQuestion` の二重実行**: `where phase = 現phase` で守っているが更新行数を見ていないため、ホストの連打や2端末操作でイベントログだけ二重に記録される。`.returning()` で0行なら中断を。
- **チーム分けのシャッフルが偏る**: `sort(() => Math.random() - 0.5)`（`splitTeams` / `splitTeamsBySize`）は偏りのあるシャッフル。Fisher–Yatesに。
- **`joinRoom` の同時参加**: 2タブ同時アクセスでPK衝突エラーになり得る。`onConflictDoNothing` で吸収を。
- **`rooms.passphrase` カラムが未使用**: 使う予定がなければスキーマから削除、あるなら名前だけ認証の補強として活用を（現状、同僚の名前を知っていれば誰にでもなりすませる。社内ツールなら許容範囲）。

---

## 💡 改善提案

### パフォーマンス（ポーリング最適化）— 効果大

全クライアントが2秒ごとに `getRoomView` を叩き、毎回**お題一覧全件**（プリセット全部）を含む十数クエリ＋lastSeenAtのUPDATEが走る。`rooms.version` を丁寧にインクリメントしているのに読み取りに使われていないのがもったいない。

1. クライアントが `?v=<既知バージョン>` を送り、変化がなければ `304` を返す（DBはversion確認の1クエリのみ）— 体感で負荷が1/10以下になる
2. `topics` はホストのStartPanelでしか使わないので、別エンドポイント化 or ホストのみに返す
3. さらに本格化するならSSE（Server-Sent Events）化。Vercel上でも動く

### テスト

現在テストがあるのは純粋関数2ファイル（`roles.test.ts` / `dto.test.ts`）のみで、このアプリの核である `room-service.ts` のフェーズ遷移（advance / cancel / expire / チーム編成バリデーション）が無防備。`@electric-sql/pglite` + drizzle を使うとDocker無しでインメモリPostgres統合テストが書けるので相性が良い。

### UX

- ホーム画面のルーム一覧が自動更新されない。ルーム画面と同様にSWRポーリングを入れると「ルーム公開を待って各自リロード」が不要になる
- 終了したルームがホームから消えるため、参加者が結果を後から見返す導線がない。「参加した過去のルーム」セクションの追加を提案
- 「誰の回答？」は自分の回答も推理対象に含まれるため全員に1問ぶんの点が入る。自分の回答を割り当て対象から除くと推理ゲームとして締まる

### コードスタイル

- `src/app/rooms/[id]/room-client.tsx` やAPIルートは1行1000文字超の圧縮スタイルで、差分レビューや共同編集が困難。Prettierを導入して機械的に整形することを推奨（挙動は変わらない）
- クライアントの `View` 型がサーバーの戻り値と手動二重管理になっている。`Awaited<ReturnType<typeof getRoomView>>` を共有すると型ずれを防げる

---

## 推奨着手順

1. ESLint修復（🔴-1）
2. 🔴-2〜5 のバグ修正
3. ポーリング最適化・テスト拡充（💡）
