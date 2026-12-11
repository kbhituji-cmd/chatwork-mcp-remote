# chatwork-mcp-remote

Chatwork を Claude から使うためのリモートMCP（Cloud Run / Streamable HTTP）。
Mac用のローカルMCP（`terao-mac-kihon` の `chatwork`）をクラウド版にしたもの。Claude Duet・claude.ai・スマホ・Claude Codeのクラウド環境から、カスタムコネクタとして使える。

## ツール（ローカル版と同じ名前）

| ツール | 内容 |
|---|---|
| chatwork_rooms | ルーム一覧（未読数つき） |
| chatwork_messages | メッセージ取得（既読にしない。unread / latest） |
| chatwork_files | 最新100件の添付一覧 |
| chatwork_file_download | 添付を取得（5MB以下の画像は画像で返す。それ以外は一時ダウンロードURL） |
| chatwork_my_tasks | 自分の未完了タスク |
| chatwork_room_tasks | ルームのタスク一覧 |
| chatwork_add_task | タスク追加（了承後のみ） |
| chatwork_post_mychat | マイチャットへ投稿 |
| chatwork_post_message | ルームへ投稿（了承後のみ） |
| chatwork_upload_link | 画像・PDFなどを送るための送信用リンク（30分有効）を作る。ページでファイルを選んで送信。Claude Codeからは curl で直接送れる |
| chatwork_upload_start / chatwork_upload_finish | Claude Duet など run.app に届かない環境用。Cloud Storage にファイルを置いてから投稿する（`UPLOAD_BUCKET` 設定時のみ表示） |
| chatwork_upload_file | ファイル添付投稿（了承後のみ。https URL か base64 で渡す。小さいファイル向け） |

### ローカル版との違い
- トークンはキーチェーンではなく Secret Manager から読む
- Macのファイルに触れないので、
  - `chatwork_file_download` の `save_dir` は無し。PDFなどは一時URLを返す。heic変換・画像縮小も無し
  - ファイル送信は `chatwork_upload_link` の送信用リンクで行う（`/u/<署名つきトークン>`。30分で期限切れ。誰でも開けるので他人に見せない）
  - `chatwork_upload_file` は `file_path` の代わりに `file_url`（https）か `content_base64` + `filename`
- 編集・削除・タスク完了などのツールは、ローカル版と同じく作っていない

## 認証
URLの `/mcp/<MCP_SECRET>` が合言葉。合言葉が違えば 404。
合言葉とChatworkトークンは Secret Manager に入れ、コード・チャット・GitHubには書かない。
※ Cloud Run のリクエストログにはURLが残るので、ログの閲覧権限は自分だけにしておく。

## デプロイ（Cloud Shell で実行）

[Cloud Shell](https://shell.cloud.google.com/) を開いて、上から順に実行する。`PROJECT_ID` は既存のCloud Runプロジェクトのもの。

```bash
gcloud config set project PROJECT_ID
```

```bash
gcloud services enable run.googleapis.com secretmanager.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com
```

ChatworkのAPIトークンを登録（入力しても画面に出ない。貼り付けてEnter）:

```bash
read -rs T && printf %s "$T" | gcloud secrets create chatwork-api-token --data-file=- ; unset T
```

URLの合言葉を作って登録:

```bash
head -c 48 /dev/urandom | base64 | tr -dc A-Za-z0-9 | head -c 48 | gcloud secrets create chatwork-mcp-secret --data-file=-
```

サービスアカウントに読み取り権限を付ける:

```bash
PN=$(gcloud projects describe $(gcloud config get-value project) --format='value(projectNumber)'); for s in chatwork-api-token chatwork-mcp-secret; do gcloud secrets add-iam-policy-binding $s --member="serviceAccount:${PN}-compute@developer.gserviceaccount.com" --role=roles/secretmanager.secretAccessor; done
```

コードを取ってきてデプロイ:

```bash
git clone https://github.com/kbhituji-cmd/chatwork-mcp-remote && cd chatwork-mcp-remote
```

```bash
gcloud run deploy chatwork-mcp --source . --region asia-northeast1 --allow-unauthenticated --max-instances 1 --memory 256Mi --set-secrets CHATWORK_API_TOKEN=chatwork-api-token:latest,MCP_SECRET=chatwork-mcp-secret:latest
```

コネクタに登録するURLを表示（このURLは人に見せない）:

```bash
echo "$(gcloud run services describe chatwork-mcp --region asia-northeast1 --format='value(status.url)')/mcp/$(gcloud secrets versions access latest --secret chatwork-mcp-secret)"
```

`--max-instances 1` は、Chatwork APIの「1秒に1回」の間隔をサーバー内で守るため。

## Duet 用の受け渡し置き場（Cloud Storage）
Duet の作業環境は run.app に接続できないが storage.googleapis.com には接続できるため、
`chatwork_upload_start` でアップロード先（resumable upload のセッションURL）を作り、Duet が curl で置いたファイルを
`chatwork_upload_finish` でサーバーが取り出して Chatwork に投稿し、置き場から消す。置き忘れは1日で自動削除。

```bash
B=gen-lang-client-0099523276-chatwork-upload
```

```bash
gcloud storage buckets create gs://$B --location=asia-northeast1 --uniform-bucket-level-access --public-access-prevention
```

```bash
echo '{"rule":[{"action":{"type":"Delete"},"condition":{"age":1}}]}' > /tmp/lc.json && gcloud storage buckets update gs://$B --lifecycle-file=/tmp/lc.json
```

```bash
PN=$(gcloud projects describe $(gcloud config get-value project) --format='value(projectNumber)'); gcloud storage buckets add-iam-policy-binding gs://$B --member="serviceAccount:${PN}-compute@developer.gserviceaccount.com" --role=roles/storage.objectAdmin
```

```bash
cd ~/chatwork-mcp-remote && git pull && gcloud run deploy chatwork-mcp --source . --region asia-northeast1 --update-env-vars UPLOAD_BUCKET=$B
```

## コネクタ登録
claude.ai → 設定 → コネクタ → カスタムコネクタを追加 → 上のURLを貼る。
Claude Duet は claude.ai のコネクタを引き継ぐので、登録すれば Duet からも使える。

## 更新
```bash
cd chatwork-mcp-remote && git pull && gcloud run deploy chatwork-mcp --source . --region asia-northeast1
```

## 手元での動作確認
```bash
CHATWORK_API_TOKEN=xxx MCP_SECRET=$(openssl rand -hex 24) PORT=8080 node server.js
```
