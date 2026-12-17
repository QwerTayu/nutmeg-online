# nutmeg-online

NUTMEG の町を作る Web アプリ。何を作るかは NOTE.md に、どう作るか・どの順に作るかは PLAN.md に書いてある。

## 手元で動かす

Node 24 と pnpm を使う。

1. `pnpm install` で入れる。
2. `server/.dev.vars.example` を `server/.dev.vars` に写し、4 つの値を入れる。`server/.dev.vars` は git に入らない。
   - `GITHUB_CLIENT_ID` と `GITHUB_CLIENT_SECRET`: nutfes の GitHub App（nutmeg-online）の設定の画面（General）にある Client ID と、そこで作る Client secret。
   - `SESSION_SECRET`: ログインの Cookie に署名する鍵。`openssl rand -hex 32` で作る。
   - `GITHUB_WEBHOOK_SECRET`: webhook の署名を確かめる secret。`openssl rand -hex 32` で作る。
3. 手元の D1 に表を作る。`pnpm db:migrate` を打つ（`server/migrations/` の SQL を、まだ当てていない分だけ当てる）。表を足したときも、もう一度打つ。
4. ターミナルを 2 つ開き、片方で `pnpm dev:server`（wrangler dev、ポート 8787）を、もう片方で `pnpm dev:client`（Vite、ポート 5173）を動かす。
5. ブラウザで http://localhost:5173 を開き、「GitHub でログイン」を押す。GitHub で nutmeg-online を認可すると町に戻り、自分の丸が GitHub の表示名（なければログイン名）で出る。画面は自分の丸のまわりを寄せて映し、丸が歩くとついていく。マスをタップ（クリック）すると、自分の丸が壁を回り込んでそこまで歩く。壁や、行けないマスをタップしても歩かない。別の GitHub アカウントで別のブラウザかシークレットウィンドウから入ると、2 つの丸が同期して動く。同じブラウザのタブどうしは同じ人になり、あとから開いたタブに切り替わる（前のタブには「ほかの画面で開いています」と出る）。

画面の `/ws` と `/auth` は、Vite が Host を変えずに wrangler dev に取り次ぐ。ブラウザで開くのは Vite の URL だけでよい。

## ログイン

GitHub App（nutmeg-online、nutfes の Organization のもの）でログインする。nutfes のメンバー（招待を承認した人）だけが入れ、ほかの GitHub アカウントには、NUTMEG のメンバーだけが入れることを伝える画面を出す。どの Organization で確かめるかは、`server/wrangler.jsonc` の `GITHUB_ORG` で決める。

- ログインすると、サーバーは署名した Cookie（`session`、30 日、HttpOnly、SameSite=Lax）を入れる。中身は GitHub の数字の ID・ログイン名・表示名・期限で、サーバーにはセッションを持たない。GitHub のトークンはログインのときに使うだけで、残さない。nutfes にいるかもログインのときだけ確かめる。
- 本人の ID（MemberId）は、GitHub のアカウントの数字の ID。webhook の活動の `githubUserId` と同じ人を指す。
- 初めてログインした人は、D1 の `members` に足す。2 回目からは、ログイン名・表示名・アバターと、最後にログインした時刻を書き直す。
- 右上の「ログアウト」を押すと、Cookie を消し、「GitHub でログイン」のボタンだけに戻る。
- GitHub に送る戻り先（redirect_uri）は、ブラウザで開いた URL のオリジンの `/auth/callback`。GitHub App の Callback URL に登録したものでなければ、GitHub が断る。今は `http://localhost:5173/auth/callback` と、スマホで開くときの URL（下）を登録してある。

段階 0 の画面は、ブラウザで作った仮の ID と打った名前を localStorage に保存していた。今の画面は、開いたときにそれを消す。仮の ID で覚えていた最後のマスは、町の Durable Object に残るが、もう読まれない。

## スマホで開く

1. Mac とスマホを、同じ Wi-Fi の同じルーターにつなぐ。
2. スマホで開く URL `http://<Mac の IP>:5173` を決める。Mac の IP は `ipconfig getifaddr en0` で分かる。`pnpm dev:client` の出す `Network:` の行のうち、`en0` のものと同じ。
3. その URL に `/auth/callback` を付けたものが、GitHub App の Callback URL に登録してあるかを確かめる（GitHub App の設定の画面の General）。なければ足す。登録していない URL で開くと、「GitHub でログイン」を押したところで GitHub が断る。IP アドレスはこのリポジトリに書かない。
4. 上の 2 つを動かしたまま、スマホのブラウザでその URL を開き、「GitHub でログイン」を押す。macOS が node への接続を許すか聞いてきたら、許可する。
5. 2 台目のスマホ（または Mac のブラウザ）でも別の GitHub アカウントで入ると、丸が同期する。画面を消して戻ると、自動でつなぎ直し、自分の丸は同じ色で同じマスに出る。左上に、つながっているかが出る。

ログインの Cookie は開いた URL（オリジン）ごとに入るので、localhost とスマホの URL では、それぞれでログインする。サーバーは、最後に歩いた道の行き先のマスを本人の ID ごとに覚えている。地図が替わってそのマスが町の外や壁の上になったときと、初めて来たときは、広場の出発点の近くに立たせる。つなぎ直すと（ページを読み直したときも）、自分の丸は同じ色で、そのマスに出る。同じ人がほかの画面でつなぐと、前の画面は切れて「ほかの画面で開いています」と出て、読み直すまでつなぎ直さない。

### 生存確認とつなぎ直し

- 画面は、見えている間 20 秒ごとに、JSON でない文字の `ping` を送る。つながったときと、画面がまた見えたときにも、すぐ 1 回送る。サーバーは `setWebSocketAutoResponse` で `pong` を返すので、町の Durable Object は起きない。値は `shared/src/heartbeat.ts` にある。
- `pong` が 10 秒来なければ、画面はその接続を捨て、つなぎ直す。
- サーバーは、人がいる間 30 秒ごとに見回る（Durable Object の alarm）。最後の `ping`（まだなければ、つないだ時刻）から 60 秒たった socket を 4001 で閉じ、ほかの人に left を流す。画面を消したまま 1〜1 分半たつと、ほかの人の画面から自分の丸が消え、戻るとつなぎ直して出る。
- 接続が切れたら（ほかの画面に替わった 4000 のほか）、画面は待ってから `/auth/me` を聞く。ログインしていればつなぎ、401 なら「ログインが切れました」と出してページを読み直し、「GitHub でログイン」のボタンだけに戻る。サーバーに届かない間は、1・2・4・8・10 秒とあけて聞き直す。

## 端末が 1 台のときに、ほかの人を足す

同じ GitHub アカウントでは 1 人として扱われるので、ブラウザを増やしても 2 人目にはならない（前の画面は「ほかの画面で開いています」になる）。手元では、`server/.dev.vars` の `SESSION_SECRET` で仮のメンバーを作って足す。どちらも GitHub を通らない。

- `pnpm dev:bots`: 仮のメンバー（ボット 1、ボット 2）が町を歩き回る。3 回に 1 回は歩いている途中で向きを変える。人数は `BOTS=3`、止めるのは Ctrl+C。
- スマホやタブレットでは、`http://<開いている URL>/dev/guest?name=名前` を開く。その名前の仮のメンバーとして町に入る（開発の Vite だけにある道で、ビルドには入らない）。
- `pnpm dev:guest 名前`: その名前の仮のメンバーとしてログインした Chrome の窓を開く。窓ごとに使い捨てのプロフィールを使うので、ふだんの Chrome には触らない。窓を閉じれば終わる。

## 町の地図

町の地図は `assets/maps/town.json`（Tiled の JSON の地図、40×30 マス、1 マス 32 px）にある。`pnpm map:town`（`scripts/make-town-map.ts`）が、この地図と仮のタイルの絵 `assets/tiles/placeholder.png` を作る。Tiled で開いて直せるが、直したあとに `pnpm map:town` を打つと、直したところは消える。

- タイルのレイヤー `ground` に地面を描く。歩けないタイル（壁・木）には、タイルセットでカスタムプロパティ `walkable`（bool）を false にしてある。タイルセットは地図に埋め込む。
- 区画はオブジェクトのレイヤー `regions` の四角で、マスの境目に合わせて置く。名前（広場・部屋A など）と、カスタムプロパティ `kind`（`plaza`・`room`・`street`）を付ける。
- 出発点は、オブジェクトのレイヤー `points` の点 `spawn`。歩けるマスに置く。

サーバーと画面は、`shared/src/town.ts` が読み込んだときに 1 回だけ読んだ地図を使う。形が合わない地図（区画に kind がない、出発点が壁の上にある、など）は、そこで投げる。`pnpm -r test` は、どの歩けるマスにも出発点から行けること、いちばん長い道がサーバーの道の上限（128 マス）に収まることも確かめる。

## 確かめる

- `pnpm -r typecheck` と `pnpm -r test` で、型と単体テストを確かめる。ログインの単体テストは、Cookie の署名と期限（`server/src/session.test.ts`）、GitHub の応答の読み方（`server/src/github.test.ts`）、GitHub の代わりの関数を渡して戻り先が返すもの（`server/src/auth.test.ts`）を確かめる。
- 確かめるスクリプトは、本物の GitHub を通らずに仮のメンバーとして入る。`server/.dev.vars` の `SESSION_SECRET` で、ログインしたときと同じ形の Cookie を自分で作る（`scripts/dev-session.ts`）。本番の鍵は手元にないので、本番には入れない。
- `pnpm check:auth` は、`pnpm dev:server` と `pnpm dev:client` を動かした状態で打つ。Vite を通したときと wrangler dev にじかに送ったときの両方で、Cookie がなければ `/auth/me` と `/ws` が 401 になること、署名のあとで中身を変えた・別の鍵で署名した・期限の切れた Cookie も 401 になること、`/auth/login` が GitHub の認可の画面に、`.dev.vars` と同じ client_id・開いた URL のオリジンの redirect_uri・state を付けて送ること、state が合わない戻りを 400 で断ること、`/auth/logout` が Cookie を消すことを確かめる。client_id は表に出さずに比べる。本物の GitHub との行き来（認可して戻り、nutfes のメンバーかを聞く）は確かめない。手でログインして確かめる。Vite と wrangler dev の URL は、`AUTH_VITE_URL` と `AUTH_WORKER_URL` で替えられる。
- `pnpm check:sync` は、`pnpm dev:server` を動かした状態で打つ。仮のメンバー 2 人の Cookie で 2 つの WebSocket をつなぎ、位置の同期・つなぎ直し・切れたときの知らせを確かめる。同じ ID でつなぎ直すと前と同じ ID と最後のマスで戻ること、開いたままの socket が 4000 で閉じられて置き換わり、ほかの人に left が流れないこと、壁を通り抜ける道が流れないことも確かめる。仮のメンバーの ID は、走らせるたびに新しくする。歩く道は地図から選ぶ。手元の wrangler dev では置き換えた socket の close が約 10 秒遅れて届くので、全体で約 17 秒かかる（手元で測った）。Vite を通すときは `SYNC_URL=ws://localhost:5173 pnpm check:sync` と打つ。
- `pnpm check:walk` は、`pnpm dev:server` を動かした状態で打つ。段階 2 の終わりの条件（3 台で歩き回っても、どの画面でも同じところに止まる。アプリを切り替えて戻っても、ずれない）を確かめる。仮のメンバー 3 人が、町の地図の上でくじで選んだマスへ 6 回ずつ歩く。半分は歩いている途中で送り、どれも 0〜300 ms 遅らせて送る。道は画面と同じ `client/src/path.ts` で作る。送った道がどれも受け付けられること、止まったあと 3 つの画面の 3 人の motion がそれぞれ同じで、最後に送った行き先に止まっていること、あとから入った 4 人目の snapshot も同じことを確かめる。歩いている途中で切れてつなぎ直したときと、前の socket を開いたままつなぎ直したときも、snapshot が残りの 2 人の画面と同じで、途中だった道の行き先に立つかを見る。`ping` に `pong` が返るかも見る。くじの種を最初に出すので、落ちたときは `WALK_SEED=<種>` を付けると同じ行き先を選び直す。置き換えた socket の close も待つので、13〜17 秒かかる（手元で測った）。
- `pnpm check:stale` は、`pnpm dev:server` を動かした状態で打つ。`ping` を送らず閉じもしない S と、20 秒ごとに `ping` を送る W をつなぎ、S がつないでから 60 秒より後、100 秒以内に 4001 で閉じられ、W に S の left が届くこと、W は閉じられないことを確かめる。サーバーの見回り（60〜90 秒）と S の close を待つので、70〜100 秒かかる。ほかの確かめには入れていない。手元の wrangler dev では、サーバーが閉じた S の close は Node に約 10 秒遅れて届き、ほかの確かめを同時に打つと 15 秒を超えたことがある（どちらも測った）。そのため、S が閉じかけ（CLOSING）になったことで、サーバーから閉じたことを先に確かめ、close は 30 秒まで待つ。
- `pnpm check:webhook` は、`pnpm dev:server` を動かした状態で打つ。署名したマージ済みの PR を送って 202 が、署名の合わないものを送って 401 が返るかを確かめる。受けた活動は、`pnpm dev:server` のログに `github activity` の行として出る。
- `pnpm check:rejoin` は、`pnpm dev:server` と `pnpm dev:client` を動かした状態で打つ。ヘッドレスの Chrome で画面を開き、Cookie がなければ「GitHub でログイン」のボタンだけが出るかを確かめる。次に、DevTools から仮のメンバーのログインの Cookie を入れて読み直し、町に入ってつながるか、段階 0 の仮の ID と名前の保存が消えるかを確かめる。マスをタップして歩かせてから読み直し、ログインのボタンが出ずに、同じ ID（同じ色）で、止まったマスに自分の丸が出るかも確かめる。画面は幅 390 px・高さ 844 px のスマホの大きさで開き、1 マスが 40 CSS px 以上で出ること、画面に映る部屋のマスのうち、まっすぐ行くと壁にぶつかるものをタップすると、壁を回り込んでそこまで歩くことも確かめる。ID とマスと道は、ページが受けた WebSocket のメッセージを DevTools から読む。マスを画面のどこでタップするかは、画面が開発中だけ置く `window.tileOnScreen` から読むので、Vite の開発サーバーで開いた画面でしか確かめられない。同じブラウザで別のタブを開くと前のタブに「ほかの画面で開いています」と出て、つなぎ直さないこと、「ログアウト」を押すとボタンだけに戻り、ブラウザから Cookie が消えることも確かめる。つながった画面が `ping` を送り `pong` を受けることは、DevTools でフレームを数えて見る。最後に、接続が切れたときを確かめる。ログインしていれば同じ ID でつなぎ直すこと、`/auth/me` が通信の失敗になる間はログインの画面に戻らずに聞き直すこと、Cookie を消してから（ほかのタブでログアウトしたのと同じ）切れると、`/ws` を打たずにボタンだけに戻り、そのあと 5 秒は `/ws` も `/auth/me` も打たないことを見る。接続を切るのは、画面が開発中だけ置く `window.dropSocket`（`pong` が来なかったときと同じく接続を捨てる）で、`/auth/me` の失敗は DevTools の Fetch で作る。Chrome は Playwright の chrome-headless-shell を探して使う。ほかの Chrome を使うときは `CHROME` に実行ファイルの場所を、Vite 以外の URL を開くときは `REJOIN_URL` を入れる。
