# 心嶼通知

## 本機預覽

執行 `node tests/preview.cjs 8086 --notices`。需要 Node.js 22 與 `@electric-sql/pglite`。只在本機開啟 `http://127.0.0.1:8086/heart-cay/#preview`。兩位範例成員共用一個記憶體資料庫，關閉程序後即清空。頁面只連本機，模擬推播不要求系統通知權限，也不會送出真實推播。

安裝功能使用瀏覽器提供的安裝提示。未提供提示時，顯示各裝置的操作引導。加入主畫面的 iPhone 需從主畫面圖示開啟心嶼，才能啟用通知。

## 測試

* 在有 Playwright、Chromium、WebKit 和 PGlite 的環境執行 `node --test --test-concurrency=3 tests/*.test.cjs`。
* 使用 Deno 2 執行 `deno check --no-lock supabase/functions/heart-push/index.ts` 及 `deno test --allow-env --no-lock tests/push-delivery.test.ts`。用獨立的測試環境執行，無需正式憑證。測試使用一次性的金鑰和模擬傳送端。
* 修改離線資源後執行 `node tests/version-shell.cjs` 並檢查 `node tests/version-shell.cjs --check`。

## 日後啟用正式服務

本機預覽不需要以下步驟。正式環境需要獨立的發布授權和裝置通知授權。

1. 核對既有五個遷移和兩位成員。只套用新增的 `202612280004_island_notices.sql`，避免重跑初始化。它為新事件建立通知，不回補歷史信件或舊券。啟用 Supabase Vault、pg_net、pg_cron 與 extensions 結構描述中的 pgcrypto。
2. 使用 Web Push 函式庫產生一次 VAPID 金鑰組。將私鑰存放在部署環境的秘密管理服務，保留同一組以免已訂閱的裝置需要重新授權。使用 Supabase Edge Function secrets 設定 `VAPID_PUBLIC_KEY`、`VAPID_PRIVATE_KEY`、`VAPID_SUBJECT`（可聯絡的 mailto 或 HTTPS 網址）及 `HEART_DISPATCH_TOKEN`（獨立且隨機的至少 32 位元組秘密值）。不要把秘密放入前端、版本庫、測試或執行紀錄。
3. 在專案 Vault 設定 `heart_vapid_public` 為同一個 VAPID 公鑰，`heart_dispatch_token` 為同一個派送秘密值，`heart_function_url` 為該專案的 HTTPS 函式網址，路徑為 `/functions/v1/heart-push`。限制 Vault、pg_net 請求與營運紀錄存取。
4. 部署 `heart-push` 時只對這個內部排程函式指定 `--no-verify-jwt`。此函式驗證 HMAC 簽章，資料庫會消耗一次性識別碼，效期 60 秒。pg_net 只傳識別碼與簽章。未經簽署、過期或重複的請求都回應 403。它只處理資料庫內待送的事件，忽略外部傳入的收件人或內容。使用平台注入的服務角色，僅後端能領取工作。
5. 執行一次 `supabase/setup/enable-push.sql`。新事件寫入後立即請求派送，另每分鐘處理到期、重試與勿擾結束的工作。若需暫停，停用 `heart_private.push_jobs` 的 `start_push` 觸發器及 `heart-push-retry` 排程。保留既有資料。
6. 發布前端後，分別在兩台個人裝置從「島上消息 → 通知設定」開啟裝置推播，按「傳送測試通知」。先確認自己裝置能收到，再依授權做雙人實機測試，包含鎖定畫面、登出後停用、已收回通知、到期膠囊與多裝置。送達時間受網路、作業系統及專注模式影響。

## 通知範圍

* 帳號偏好控制推播類型，裝置各自選擇是否訂閱。裝置停止訂閱後，島上仍可查閱最近 30 天的最新 30 則消息。登島提醒預設關閉，間隔超過 30 分鐘才視為重新登島。
* 預設鎖定畫面使用一般提醒。即使選擇顯示類型，也不傳信件內容、署名或信箱。系統已顯示的提醒無法保證撤回。點擊時會再次查驗身分和信件可見性。
* 台灣時間 23:00 至 08:00 預設延後。測試通知例外。心跳邀請與登島超過 15 分鐘即不再推送。一般工作 24 小時後失效。待送工作以事件和裝置去重，同一事件重試沿用通知標籤。外部推播服務未承諾完全只送一次。
* 想念、回抱與邀請各有一分鐘冷卻，同一則想念只能回抱一次。回抱播放島上的動畫，不計入共同甜蜜度。
