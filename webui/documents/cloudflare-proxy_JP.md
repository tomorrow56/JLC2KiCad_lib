# EasyEDA 専用 Cloudflare Workers 中継の実装と設定手順

## 概要

GitHub Pages 版の変換画面から EasyEDA API を利用するための専用中継です。
GitHub Pages は静的ファイルを配信し、Cloudflare Workers は API 通信だけを担当します。
KiCad 形式への変換と ZIP 作成はブラウザ内で行います。

この文書は `webui/documents/` に保存していますが、接続設定の対象は
`webui-pages/` です。Node.js サーバー版の `webui/` ではありません。

- 公開画面: https://tomorrow56.github.io/JLC2KiCad_lib/
- 専用中継: https://jlc2kicad-proxy.tomorrow56.workers.dev
- ブラウザ側コード: [easyedaApi.ts](../../webui-pages/src/lib/easyedaApi.ts)
- Worker コード: [cloudflare-worker.js](cloudflare-worker.js)

Worker コードは、今回ダッシュボードへ貼り付け、動作確認したコードを保存したものです。
Cloudflare から自動取得したものではありません。以後変更する際は、
このファイルと Cloudflare 側を両方更新してください。

## 導入の背景

EasyEDA API がブラウザ向けの CORS 許可ヘッダーを返さないため、
GitHub Pages の JavaScript から応答を直接読み取れません。
以前は無料の公開 CORS プロキシを使っていましたが、停止・認証要求・
回数制限により `TypeError: Failed to fetch` が発生しました。

専用 Worker から EasyEDA にサーバー間通信を行い、その応答に CORS 許可を付けます。
EasyEDA 自体の認証やアクセス制限を解除するものではありません。

## 構成と処理の流れ

```text
ブラウザ（GitHub Pages）
  │ 部品情報取得の GET
  ▼
専用 Cloudflare Worker
  │ メソッド・Origin・API パスを検証
  │ https://easyeda.com に転送
  ▼
EasyEDA API
  │ JSON 応答
  ▼
専用 Cloudflare Worker
  │ HTTP ステータスと Content-Type を検査
  │ CORS ヘッダーを付けて本文を転送
  ▼
ブラウザ
  └─ シンボル・フットプリント生成、ZIP 作成
```

通常は UUID 取得、シンボル取得、フットプリント取得の約3回を中継します。
3D モデルはブラウザから `modules.easyeda.com` へ直接アクセスします。

## Cloudflare 側の作成手順

1. Cloudflare のアカウントを作成し、メール認証を済ませます。
2. ダッシュボードの **Compute → Workers & Pages** を開きます。
3. **Create application / Create app → Start with Hello World!** を選びます。
4. Worker 名を `jlc2kicad-proxy` などに設定し、**Deploy** を押します。
5. 作成後の **Edit code** を開きます。
6. `worker.js` の雛形全体を、同梱の `cloudflare-worker.js` に置き換えます。
7. 自分の環境で運用する場合は `ALLOWED_ORIGIN` を公開サイトのオリジンに変更します。
8. **Deploy** を押して保存・公開します。

メニュー名は Cloudflare の画面更新により変わる場合があります。
独自ドメインの追加は不要で、提供される `workers.dev` ドメインを使用できます。
アカウント情報、パスワード、API トークンをリポジトリに保存しないでください。

### 動作確認

今回の環境では、次をブラウザで開きます。

```text
https://jlc2kicad-proxy.tomorrow56.workers.dev/api/products/C42459160/svgs
```

`"success":true` と部品情報の JSON が返れば UUID 取得が成功しています。
その応答にある `component_uuid` を使って、次のパスも確認します。

```text
/api/components/<取得した32桁のUUID>
```

Worker のルート `/` を開くと `API path not allowed` が返ります。これは正常です。

## GitHub Pages 側の接続設定

`webui-pages/src/lib/easyedaApi.ts` の `CORS_PROXIES` 先頭に専用中継を設定しています。

```typescript
const CORS_PROXIES = [
  (url: string) =>
    `https://jlc2kicad-proxy.tomorrow56.workers.dev${new URL(url).pathname}`,
  // 以下は既存の公開プロキシ
];
```

上記は説明用の抜粋です。実ファイルには公開プロキシのフォールバックもあります。
`new URL(url).pathname` によってホストを置き換え、API パスだけを Worker に渡します。

```text
変更前: https://easyeda.com/api/products/C42459160/svgs
変更後: https://jlc2kicad-proxy.tomorrow56.workers.dev/api/products/C42459160/svgs
```

自分の Worker を作成した場合は、この接続先ホストを変更してください。
フロントエンドに秘密の API キーを埋め込む必要はありません。

### Pages への反映手順

1. 接続先コードの変更を確認し、対象ファイルをコミットします。
2. `master` へ push します。
3. GitHub Actions の **Deploy to GitHub Pages** が成功したことを確認します。
4. 公開画面を再読み込みします。古い画面が残る場合は Mac では **⌘Shift+R** を使います。
5. `C42459160` などで変換し、ログと ZIP の内容を確認します。

**GitHub Pages のデプロイでは Worker は更新されません。**
Worker の修正は Cloudflare 側でも別途 Deploy してください。

## Worker コードの解説

### エントリーポイント

```javascript
export default {
  async fetch(request) {
    // リクエストの検証と中継
  },
};
```

Workers の ES Modules 形式です。アクセスごとに `fetch` ハンドラーが呼ばれ、
`Response` またはそれを返す Promise を返却します。
同梱コードは `webui/` の Node.js サーバーから読み込むものではありません。

### Origin と CORS ヘッダー

```javascript
const ALLOWED_ORIGIN = "https://tomorrow56.github.io";
```

受け取った `Origin` が存在し、設定値と違う場合は403を返します。
レスポンスには次のヘッダーを付けます。

```text
Access-Control-Allow-Origin: https://tomorrow56.github.io
Access-Control-Allow-Methods: GET, OPTIONS
Vary: Origin
```

これにより、許可されたサイトの JavaScript が Worker の応答を読み取れます。
Origin にパスは含まれないので、`/JLC2KiCad_lib/` 単位の制限ではありません。
Origin のないアクセスも許可しており、アドレスバーや curl から確認できます。

**Origin 制限は認証ではありません。** ブラウザ以外ではヘッダーを自由に設定できるため、
第三者による利用を完全には防止できません。

### メソッドとパスの制限

許可するメソッドは GET と OPTIONS のみです。
OPTIONS には204を返し、それ以外のメソッドには405を返します。
通常の GET と Accept ヘッダーだけなら、一般に事前確認は発生しません。
任意のカスタムヘッダーを許可する実装ではありません。

```javascript
const ALLOWED_PATH =
  /^\/api\/(?:products\/C\d+\/svgs|components\/[a-f0-9]{32})$/i;
```

- `^` と `$`: パス全体の一致を要求します。
- `C\d+`: C で始まる部品番号です。
- `[a-f0-9]{32}`: 32桁の16進数 UUID です。
- `i`: 大文字・小文字を区別しません。

クエリ文字列も禁止しています。任意の転送先 URL を指定できないため、
汎用の公開プロキシとしては利用できません。

### EasyEDA への接続

```javascript
const upstream = await fetch(
  `https://easyeda.com${url.pathname}`,
  {
    headers: {
      "Accept": "application/json",
    },
    redirect: "manual",
    signal: AbortSignal.timeout(15000),
  },
);
```

転送先ホストは `easyeda.com` に固定し、必要な Accept ヘッダーのみを送ります。
利用者の Cookie や認証情報をそのまま転送しません。
接続は15秒で打ち切り、リダイレクト先には自動で移動しません。

当初設定した `redirect: "error"` は実際の Workers 環境で
`Invalid redirect value` となったため、`manual` に修正しました。

### 応答の検査とストリーム転送

HTTP ステータスが成功でなければ、そのステータスをエラーとして返します。
Content-Type が `application/json` を含まない場合は502を返します。
JSON 内部の `success` やデータ構造は Worker では検証せず、ブラウザ側で扱います。

```javascript
return new Response(upstream.body, {
  status: upstream.status,
  headers: {
    ...corsHeaders,
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  },
});
```

本文を解析し直さず、ストリームとして返します。
現在は `no-store` を指定し、独自のキャッシュ処理は実装していません。

### エラー処理

共通の `reply()` がエラー応答にも CORS ヘッダーを付けます。
接続例外は `console.error()` で詳細を記録し、ブラウザには
`Unable to connect to EasyEDA` と502を返します。
スタックトレースを公開レスポンスに含めない構成です。

ブラウザ側の `fetchWithProxy()` は各接続先を最大30秒で順に試します。
すべて失敗すると、接続先ホストごとの HTTP ステータスや通信エラーをまとめます。
HTTP 200 後の JSON 解析失敗は、このフォールバックの対象外です。

## トラブルシューティング

| 症状 | 確認内容 |
| --- | --- |
| `API path not allowed` | 許可された API パスか、余計なクエリがないか |
| `Origin not allowed` | Worker の `ALLOWED_ORIGIN` が公開画面のオリジンと一致するか |
| `Invalid redirect value` | `redirect` が `manual` になっているか |
| `Unable to connect to EasyEDA` | Worker の Observability → Logs で例外・タイムアウトを確認 |
| `EasyEDA returned HTTP ...` | EasyEDA 側の応答ステータスを確認 |
| Worker では成功、Pages では失敗 | 接続先、CORS ヘッダー、Pages デプロイ、ブラウザの Network を確認 |
| 3D モデルのみ失敗 | 中継とは別のモデル配信サーバーへの直接通信を確認 |

画面のプレビューに古いエラーログが残る場合があります。
再実行した時刻のログと、現在返っている応答を区別してください。

## 運用上の制約と費用

- 認証、独自のレート制限、キャッシュは未実装です。
- Origin 制限だけを不正利用防止策とせず、Cloudflare の使用量を確認します。
- 専用 Worker が失敗すると、現在は公開プロキシにも要求が送られます。
- Cloudflare が正常でも、EasyEDA 側の制限・障害で取得できない場合があります。
- Workers 無料プランから開始できます。料金・制限は変更されるため、
  [公式料金表](https://developers.cloudflare.com/workers/platform/pricing/) を確認してください。
- GitHub に push する前に差分を確認し、秘密情報が含まれていないことを確認します。
