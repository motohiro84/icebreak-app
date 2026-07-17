# DBドライバスパイク決定

`startGuessing` / `startVoting` は、条件付き状態更新・対象者固定・監査イベント追加を同一の対話的トランザクションで行う必要がある。そのため、HTTPクエリ単位のドライバではなく、ローカルPostgreSQLとNeon pooled接続の両方で同じトランザクションAPIを使える `postgres-js` + Drizzleを採用した。

DBアクセスは `src/db/client.ts` に隔離し、アプリは `DATABASE_URL`、マイグレーションは `DIRECT_URL` を使用する。
