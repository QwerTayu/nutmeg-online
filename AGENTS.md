# nutmeg-online

- 実装は PLAN.md を正本にして進める。段階の順番・技術の構成・データの形は PLAN.md に従い、変えるときは先に ADR.md（決めたことの表）に足す。
- ゲームの構想の正本は NOTE.md。構想の側のセッションが書き足しているので、実装の側から書き換えるときはユーザーに確かめる。
- PLAN.md と NOTE.md が食い違ったら、どちらかに合わせる前にユーザーに確かめる。
- NOTE.md は git に入れない（.gitignore）。NOTE.md から PLAN.md・ADR.md への取り込みは、次の流れでくり返す。
  1. 構想の側が NOTE.md で構想を立てる。
  2. まとまったら、決まりは ADR.md に、段階と作り方は PLAN.md に取り込んでコミットする。どちらも公開されるので、個人の情報などは入れない（下の「公開リポジトリにする前提」）。
  3. そのコミットのあとに `pnpm note:snapshot` を打つ。取り込んだ NOTE.md の写しが、そのコミットの ID の名前で `notes/NOTE.<コミットID>.md` に残る（notes/ も git に入れない）。直前のコミットが PLAN.md も ADR.md も変えていなければ、写さずに止まる。
  4. NOTE.md の構想がまたまとまったら、1〜3 をくり返す。前の版との違いは `diff notes/NOTE.<前のID>.md NOTE.md` で、そのとき PLAN.md・ADR.md をどう変えたかは `git show <コミットID>` で見る。

## 公開リポジトリにする前提

このリポジトリは、最後には public のリポジトリに push する。git の履歴も含めて公開されるので、コミットに機密の情報を入れない。迷ったら、コミットする前にユーザーに聞く。

- 入れないもの: secret・トークン・API キー（`.dev.vars` は git に入れず、形だけを `.dev.vars.example` に書く）、手元のネットワークの情報（LAN の IP アドレス・ホスト名）、メンバーの連絡先やアカウントの ID、Slack・Notion・Drive の中身や URL、非公開の資料へのリンク。
- 例や fixture は、GitHub のドキュメントの見本（`octocat` など）や `example.com` で作る。
- 迷うもの（メンバーの名前、NUTMEG の内部の事情、アーティファクトの URL など）は、書く前にユーザーに聞く。
