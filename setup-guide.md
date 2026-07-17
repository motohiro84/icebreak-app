# 環境構築手順

## ローカル（Docker PostgreSQL）

前提: Docker Desktop、Node.js LTS、pnpm。

```bash
cp .env.example .env.local
# SESSION_SECRET に32文字以上のランダム値を設定
pnpm install
docker compose up -d db
pnpm db:migrate
pnpm db:seed
pnpm dev
```

初期ユーザーは `data/seed-users.csv`、プリセットお題は `data/preset-topics-v1.csv` で管理します。ユーザーを変更する場合はCSVを編集してから `pnpm db:seed` を再実行してください。`.env.local` にはSEEDデータを置きません。DB停止は `docker compose stop db`、完全初期化は `docker compose down -v`。

ユーザーロールは `admin` / `operator` / `member`。最低1名の有効な管理者を維持してください。管理者ロールの変更は管理者のみ実行でき、表示名の再入力確認が必要です。

## Vercel + Neon

1. Neonを AWS ap-southeast-1（Singapore）で作成する。
2. VercelにリポジトリをImportする。`vercel.json` によりFunctionは `sin1` で動作する。
3. Production / Previewに `DATABASE_URL`（pooled）、`DIRECT_URL`（direct）、`SESSION_SECRET` を設定する。
4. direct接続で `pnpm db:migrate`、次に `pnpm db:seed` を実行する。
5. ログイン → ルーム作成 → 多数派を1問実行し、360px幅と2端末同期を確認する。

## 月次バックアップ

```bash
pg_dump "postgresql://...(direct)..." --format=custom --file=backup/icebreak_YYYYMMDD.dump
```

ローカルとクラウドの2箇所へ保管し、直近12か月分を維持します。パイロット前に空DBへ `pg_restore` し、users / rooms / answers件数を照合してください。

## 本番確認

- Vercel Function: sin1 / Neon: ap-southeast-1
- 発表前APIに「誰の回答？」の作者IDや嘘つきの `isLie` が含まれない
- 期限切れルームが一覧に出ない
- 非商用・個人利用がVercel Hobby条件に該当する
