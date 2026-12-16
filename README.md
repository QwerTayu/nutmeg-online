# nutmeg-online

NUTMEG の町を作る Web アプリ。何を作るかは NOTE.md に、どう作るか・どの順に作るかは PLAN.md に書いてある。

## 手元で動かす

Node 24 と pnpm を使う。

1. `pnpm install` で入れる。
2. webhook の secret を作る。`printf 'GITHUB_WEBHOOK_SECRET=%s\n' "$(openssl rand -hex 32)" > server/.dev.vars` を打つ。`server/.dev.vars` は git に入らない。形は `server/.dev.vars.example` にある。
3. ターミナルを 2 つ開き、片方で `pnpm dev:server`（wrangler dev、ポート 8787）を、もう片方で `pnpm dev:client`（Vite、ポート 5173）を動かす。
4. ブラウザで http://localhost:5173 を開き、名前を入れて「入る」を押す。マスをタップ（クリック）すると、自分の丸がそこまで歩く。別のブラウザかシークレットウィンドウでも開くと、2 つの丸が同期して動く。同じブラウザのタブどうしは同じ人になり、あとから開いたタブに切り替わる（前のタブには「ほかの画面で開いています」と出る）。

画面の `/ws` は Vite が wrangler dev に取り次ぐ。ブラウザで開くのは Vite の URL だけでよい。

## スマホで開く

1. Mac とスマホを、同じ Wi-Fi の同じルーターにつなぐ。
2. 上の 2 つを動かしたまま、スマホのブラウザで `http://<Mac の IP>:5173` を開く。Mac の IP は `ipconfig getifaddr en0` で分かる。`pnpm dev:client` の出す `Network:` の行のうち、`en0` のものと同じ。
3. macOS が node への接続を許すか聞いてきたら、許可する。
4. 2 台目のスマホ（または Mac のブラウザ）でも同じ URL を開くと、丸が同期する。画面を消して戻ると、自動でつなぎ直し、自分の丸は同じ色で同じマスに出る。左上に、つながっているかが出る。

段階 0 の間は、名前は自分で打ったものを使い、ブラウザに保存する。2 回目からは、名前の画面を出さずに保存した名前で入る。名前を変えるときは、右上の「名前を変える」を押す。本人の ID は、初めて開いたときにブラウザが作って保存し、名前を変えても変わらない。サーバーは、最後に歩いた道の行き先のマスを ID ごとに覚えている。つなぎ直すと（ページを読み直したときも）、自分の丸は同じ色で、そのマスに出る。同じ ID でほかの画面がつなぐと、前の画面は切れて「ほかの画面で開いています」と出て、読み直すまでつなぎ直さない。段階 1 で GitHub のログインに置き換える。

## 確かめる

- `pnpm -r typecheck` と `pnpm -r test` で、型と単体テストを確かめる。
- `pnpm check:sync` は、`pnpm dev:server` を動かした状態で打つ。2 つの WebSocket でつなぎ、位置の同期・つなぎ直し・切れたときの知らせを確かめる。同じ ID でつなぎ直すと前と同じ ID と最後のマスで戻ること、開いたままの socket が 4000 で閉じられて置き換わり、ほかの人に left が流れないこと、ID が UUID でなければ 400 で断ることも確かめる。手元の wrangler dev では置き換えた socket の close が約 10 秒遅れて届くので、全体で約 17 秒かかる（手元で測った）。Vite を通すときは `SYNC_URL=ws://localhost:5173 pnpm check:sync` と打つ。
- `pnpm check:webhook` は、`pnpm dev:server` を動かした状態で打つ。署名したマージ済みの PR を送って 202 が、署名の合わないものを送って 401 が返るかを確かめる。受けた活動は、`pnpm dev:server` のログに `github activity` の行として出る。
- `pnpm check:rejoin` は、`pnpm dev:server` と `pnpm dev:client` を動かした状態で打つ。ヘッドレスの Chrome で画面を開き、名前を入れて入ったあと、読み直しても名前の画面が出ずにつながるか、「名前を変える」で名前の画面に戻るかを確かめる。マスをタップして歩かせてから読み直し、同じ ID（同じ色）で、止まったマスに自分の丸が出るかも確かめる。ID とマスは、ページが受けた WebSocket のメッセージを DevTools から読む。名前を変えても ID が変わらないこと、同じブラウザで別のタブを開くと前のタブに「ほかの画面で開いています」と出て、つなぎ直さないことも確かめる。Chrome は Playwright の chrome-headless-shell を探して使う。ほかの Chrome を使うときは `CHROME` に実行ファイルの場所を、Vite 以外の URL を開くときは `REJOIN_URL` を入れる。
