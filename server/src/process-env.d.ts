// wrangler がバンドルするときに、文字列に置き換える。wrangler dev では "development"、wrangler deploy では "production"。
// 実行するときの環境変数ではないので、本番の Worker で値が変わることはない。
declare const process: { readonly env: { readonly NODE_ENV: string } };
