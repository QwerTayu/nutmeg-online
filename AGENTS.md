# nutmeg-online

- 実装は PLAN.md を正本にして進める。段階の順番・技術の構成・データの形は PLAN.md に従い、変えるときは先に PLAN.md の「決めたこと」に足す。
- ゲームの構想の正本は NOTE.md。構想の側のセッションが書き足しているので、実装の側から書き換えるときはユーザーに確かめる。
- PLAN.md と NOTE.md が食い違ったら、どちらかに合わせる前にユーザーに確かめる。
- NOTE.md は git に入れない（.gitignore）。NOTE.md の中身を PLAN.md に取り込むときは、先に `pnpm note:snapshot` で `notes/NOTE.<日時>.md` に写しを作り（notes/ も git に入れない）、PLAN.md の「取り込んだ NOTE.md の版」に、その写しの名前と取り込んだことを書く。

## 公開リポジトリにする前提

このリポジトリは、最後には public のリポジトリに push する。git の履歴も含めて公開されるので、コミットに機密の情報を入れない。迷ったら、コミットする前にユーザーに聞く。

- 入れないもの: secret・トークン・API キー（`.dev.vars` は git に入れず、形だけを `.dev.vars.example` に書く）、手元のネットワークの情報（LAN の IP アドレス・ホスト名）、メンバーの連絡先やアカウントの ID、Slack・Notion・Drive の中身や URL、非公開の資料へのリンク。
- 例や fixture は、GitHub のドキュメントの見本（`octocat` など）や `example.com` で作る。
- 迷うもの（メンバーの名前、NUTMEG の内部の事情、アーティファクトの URL など）は、書く前にユーザーに聞く。
