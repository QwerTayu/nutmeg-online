# 本番の移行手順（Cloudflare のアカウント・公開先・リポジトリ）

`PLAN.md` の「まだ決めていないこと」にある、本番の公開先と Cloudflare のアカウント（今は仮）を移すときの手順書。**移すと決めるまでは、読むだけにする。** この手順は、まだ実際には打っていない（2026-12-24 の時点）。移すときは、打ちながら直す。 値（ID・secret・アカウント名）はここに書かない。

## 先に決めること

1. **移すか。** 移すなら、メンバーに配る前（1 月より前）にする。配ったあとだと、ログイン・ホーム画面のアプリ・通知の登録のやり直しが全員に出る。
2. **公開先のドメインを変えるか。** これで、メンバーへの影響が決まる（下の表）。
   - **変えない**: ドメインの DNS を新しいアカウントの Cloudflare に置く（ゾーンを移すか、新しいアカウントで同じドメインを受ける）。ログイン・ホーム画面のアプリ・通知の登録は、そのまま使える（secret を同じ値で持ち込むとき）。
   - **変える**: ログインの Cookie・ホーム画面のアプリ・通知の登録は、オリジン（ドメイン）ごとなので、全員がやり直しになる。
3. **リポジトリの置き場**（個人のまま／NUTMEG の Organization に移す）。リポジトリの移動は、本番の移行とは独立に先でも後でもよい。ただし、GitHub の webhook の送り先（本番の URL）と、GitHub App の持ち主（nutfes の Organization）は、リポジトリの移動と関係なく残る。
4. **Durable Object の中身を写すか**（下の「移らないもの」）。写すなら、移行の前に書き出す口を足す必要がある。

## 何が移り、何が移らないか

| もの | 移るか | 備考 |
|---|---|---|
| コード | 移る | git の中身。`server/wrangler.jsonc` の `database_id` だけ、新しいアカウントの値に替える |
| D1（`members`・`activities`・`guilds`・`guild_repositories`・`push_devices`・`push_settings` など） | **移る（書き出して写す）** | `wrangler d1 export` と `wrangler d1 execute --file` |
| Durable Object（`positions`・`facility`・`town_news`・`counted_delivery`・`visits`・`visit_totals`） | **移らない** | アカウントをまたいで写せない。町の設備の段・ボットや人の最後の位置・速報・数えた活動・入退室の履歴が、空から始まる。写したいなら、先に書き出して取り込む口を足す（決めること 4） |
| secret | 移らない | 新しいアカウントで入れ直す。名前の一覧は `server/.dev.vars.example` |
| Realtime（Serverless SFU）のアプリ | 移らない | 新しいアカウントで作り直し、`REALTIME_APP_ID`・`REALTIME_APP_TOKEN` を入れる |
| GitHub App | 移らない（持ち主はそのまま） | Callback URL と Webhook URL（ドメインを変えるとき）を書き換える |
| ログインの Cookie（署名付き） | `SESSION_SECRET` と公開先のドメインが同じなら残る | どちらかが変わると、全員ログインし直し |
| 通知の購読・ホーム画面のアプリ | ドメインが同じで、VAPID の鍵を同じ値で持ち込めば残る | ドメインが変わると、全員が登録し直し |

## 手順

各手順は、`server/` で打つ。新しいアカウントには、`wrangler login`（または `--profile`）で入る。**旧い環境は、確かめが終わるまで消さない。**

### A. 準備

1. 新しいアカウントの Cloudflare に、Workers・D1・Durable Object・Realtime が使える有料・無料の枠があることを確かめる。無料枠の見積もりは `PLAN.md` の「無料枠に収める作り方」。
2. 旧い環境の secret の値を、手元の `server/.prod.vars`（git に入れないファイル。`ADR.md` の 2026-12-17）で確かめる。無ければ、GitHub App と Cloudflare の画面から作り直す（`SESSION_SECRET`・`GITHUB_WEBHOOK_SECRET` は新しく作ってよい。`GITHUB_WEBHOOK_SECRET` は GitHub App の Webhook secret にも同じ値を入れる）。
3. 新しいアカウントで、GitHub App の Callback URL（今の分に足す。10 個まで）に、新しい公開先の `/auth/callback` を足す準備をする。

### B. 新しいアカウントに環境を作る

1. D1 を作る: `wrangler d1 create nutmeg-online`。出た `database_id` を `server/wrangler.jsonc` に書く（このファイルの `database_id` は git に入っているので、変更は PR にする）。
2. 旧い D1 を書き出す: 旧いアカウントで `wrangler d1 export nutmeg-online --remote --output <ファイル>.sql`。書き出したファイルには、メンバーの GitHub の ID・名前・通知の宛先が入る。**git に入れない。**
3. 新しい D1 に入れる: 新しいアカウントで `wrangler d1 execute nutmeg-online --remote --file <ファイル>.sql`。続けて `pnpm db:migrate:remote` を打ち、足りない migration が無い（適用済み）ことを確かめる。
4. secret を入れる: `wrangler secret bulk <ファイル>`（`KEY=VALUE` の .env 形式）。ファイルは git に入れず、入れ終えたら消す。`VAPID_PUBLIC_KEY`・`VAPID_PRIVATE_KEY`・`VAPID_SUBJECT`（通知の購読を残すなら、旧い値と同じ）、`REALTIME_APP_ID`・`REALTIME_APP_TOKEN`（新しく作ったもの）を忘れない。
5. 新しいアカウントで Realtime（Serverless SFU）のアプリを作り、App ID と App Secret を secret に入れる。

### C. 先に試す（本番の URL を替えずに）

1. 公開先のドメインを付けずに、新しいアカウントの `workers.dev` に出す（`--domain` を付けない）。`pnpm deploy:prod` は旧い公開先のドメインを渡すので、試しのときは `server/` で、ビルドしてから `wrangler deploy` だけを打つ。
2. 試しの URL の `/auth/callback` を GitHub App の Callback URL に足し、ログインして町に入る。
3. 確かめる（下の「確認の一覧」）。Webhook は、本物の配達を使うと本番に二重で届くので、この段では GitHub App の Webhook URL は替えない。

### D. 切り替え

1. 町の同期が止まっても困らない時間（メンバーが少ない時間）を選び、メンバーに知らせる。
2. ドメインを変えないとき: 新しいアカウントでドメインを受ける（`pnpm deploy:prod`。`--domain` 付き）。DNS が新しいアカウントを向くのを待つ。
3. ドメインを変えるとき: `server/package.json` の `deploy:prod` の `--domain` と、GitHub App の Callback URL を、新しい公開先に替える。
4. GitHub App の Webhook URL を、新しい公開先の `/webhooks/...` に替える。GitHub App の設定の「Advanced」にある「Recent Deliveries」で、新しい届け先に 202 が返ることを確かめる。
5. 「確認の一覧」を、本番の URL で通す。

### E. 後始末

1. 旧い環境のサービスは、1〜2 週間は消さずに置く。戻すときは、GitHub App の URL と DNS を旧い向きに戻すだけにする。
2. 書き出した D1 のファイルと、secret のファイルを、手元から消す。
3. `PLAN.md` の「まだ決めていないこと」と `ADR.md` を、決めた内容に直す。

## 確認の一覧

- ログイン: nutfes の Organization のメンバーが入れる。外のアカウントは、メンバーだけが入れる旨の画面になる。
- 町: 入室して歩ける。別の端末で、同じ町の丸が同期する。再読み込みで位置が戻る。
- 速報・設備: GitHub の活動（テスト用の配達でよい）が、町の速報と設備に出る。重複して数えない。
- 通知: 町にいない人に、通知が届く。
- ボイスチャット: 近づくと声が聞こえ、離れると止まる。月の送信量の制限が効く。
- ホーム画面のアプリ（iPhone の PWA）: ログインから戻れる。
- Cloudflare の使用量が、無料枠に収まる見込みである。

## 戻し方

切り替え（D）のあとで問題が出たら、GitHub App の Callback URL・Webhook URL と DNS を、旧い向きに戻す。旧い環境の D1 と Durable Object は、切り替えのあとの分が入っていないので、戻したあとに、新しい環境で起きた分（メンバーの設定の変更など）は失われる。

## 未決

- Durable Object の中身（設備の段・入退室の履歴など）を写す仕組みを作るか。
- 新しいアカウントを、誰の持ち物にするか（個人か、NUTMEG の持ち物か）。Cloudflare のアカウントの持ち主が替わると、請求と権限の整理が要る。
