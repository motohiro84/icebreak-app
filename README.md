# Icebreak

チーム会向けのアイスブレイク＆ワーク進行アプリです。「多数派はどっち？」「誰の回答？」「嘘つき自己紹介」「ワーク」の4モードを、スマホとPCから同じルームで利用できます。

## ローカル起動

1. `.env.example` を `.env.local` にコピーし、`SESSION_SECRET`（32文字以上）を設定
2. `pnpm install`
3. `docker compose up -d db`
4. `pnpm db:migrate`
5. `pnpm db:seed`
6. `pnpm dev` → http://localhost:3000

初期ユーザーは `data/seed-users.csv`、プリセットお題は `data/preset-topics-v1.csv` で管理します。`.env.local` にSEEDデータは置きません。

`seed-users.csv` の `role` は `admin`（管理者）/ `operator`（運用）/ `member`（一般）の3種類です。管理者だけがロールを変更でき、運用担当はメンバーの追加・有効化、お題管理、分析表とCSV出力を利用できます。管理画面の分析タブでは6種類のデータを検索・列別フィルター・並び替えできます。

詳しい本番設定・バックアップは [setup-guide.md](./setup-guide.md) を参照してください。
