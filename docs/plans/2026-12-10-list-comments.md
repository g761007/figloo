# 讀取 Figma 留言：`list_comments`，以及截圖不拍進新的留言標記

日期：2026-12-10
狀態：計畫，待使用者審閱；尚未實作
依據：2026-12-10 在使用者私人檔案上的探查（檢視權限、英文 UI、Dia 瀏覽器），以及 Critic 對 main（0.8.1，6683e18）的唯讀審查

## 使用情境

設計師與 PM 把回饋留在 Figma 的留言裡：「這個間距改成 16」「空狀態還沒定案」「按鈕文案以這則為準」。工程師請 agent 實作畫面時，這些回饋常常比畫布更新，卻不在圖層面板，也不在快照裡。目前 agent 只能請使用者自己去翻留言、再貼回對話。

`list_comments` 讓 agent 直接讀 Figma 右側邊欄的 Comments 面板，列出目前 page 未解決的討論串，交給 agent 與使用者一起判斷哪些和手上的工作有關。

## 目標與非目標

目標：

- 新的唯讀工具 `list_comments`，讀 Figma 網頁介面右側邊欄的 Comments 面板。
- 預設只讀目前 page、未解決的討論串。
- 每個討論串回傳：編號（例如 `#29`）、page 名稱、作者（照畫面顯示）、時間（照畫面顯示的相對時間，例如「2 days ago」）、完整內文、回覆數、未讀標記。
- 讀完後還原使用者原本的側邊欄分頁、工具與畫面。
- 一併修正：`capture`、`snapshot_layer` 與 `survey_thumbnails` 的截圖不再拍進新版的留言標記。

非目標：

- 不把留言對應到 frame 或圖層。探查中，面板的列與畫布上的標記都沒有 node ID（見下方「探查結果」），v1 不做。
- 不讀回覆的內容，只讀回覆數。
- 不完整支援已解決的討論串；是否以參數開放，列為待決問題。
- 不寫入：不回覆、不解決、不新增、不刪除，永遠如此（唯讀是設計原則）。
- 不用 Figma REST API、不用 Figma 官方 MCP、不用任何 token，也不讀 Figma 或 React 的內部狀態；只讀頁面渲染出的 DOM、ARIA 與 open shadow DOM。
- 留言不存檔，也不混進 `survey_frames`、`snapshot_layer` 等其他工具的結果。
- 不開啟討論串（開啟會移動畫面並標為已讀），也不用「Copy link」。

## 探查結果，2026-12-10

對象：使用者的私人檔案，檢視權限，英文 UI，Dia 瀏覽器。以下名稱與內容一律以佔位文字表示。

### 無障礙樹，預設狀態

- 右側邊欄有「Comments」與「Properties」兩個分頁，選中的是 Properties。
- 工具列有 `toggle button Comment (13 unread)`。
- `container Comments on canvas` 裡只有 `button Create new comment`；畫布上的留言標記不在無障礙樹中。

### 點選 Comments 分頁之後

- 工具切到 Comment 模式：Move 關閉、Comment 開啟。畫布的縮放與位置沒有變，討論串也沒有被標為已讀。
- 面板裡有 `container Comments panel`、`search text field Search for comments`、`pop up button Sort/Filter` 與 `pop up button Settings`。
- 每個討論串是 `button Select comment by <作者>, <第一段>, [Unread comment thread,] N replies`；已讀的討論串沒有「Unread comment thread」。接著依序是：
  - `text #<n> · <page 名稱>`
  - `text <作者>`
  - 一個空的 text
  - `text <相對時間>`
  - 內文，可能是文字，也可能是項目清單；畫面上會以「…」截斷，無障礙樹中是全文
  - 有回覆時是 `text N reply|replies`
- 17 個討論串一次全部渲染，沒有截斷；更多時的行為未知。

### DOM

- 面板的列：每列是 `div.comments_row_presentation--cardRoot--<hash>` 裡的 `button[data-card-main-action][aria-label="Select comment by …"]`。各列以絕對定位排在一個很高的容器裡，所以清單可能是虛擬化的。列的屬性中沒有留言 ID 或 node ID。
- 畫布上的標記：`<clustered-pins data-fullscreen-intercept>` 有 open shadow root，裡面是 `div.overlay[data-testid="clustered-comments-wrapper"][aria-hidden="true"]`。每個標記是 `<figma-pinnable-comment-pin id="<10 位數的留言 ID>" style="transform: translate3d(x,y,0)">`，內含 `div[data-testid="pinnable-comment-pin"][role=button][aria-label]`、頭像，以及有標題、內文與回覆摘要的預覽。標記沒有 node 或 frame ID，而且只渲染畫面附近的標記。
- class 含「comment」的元素中，沒有任何屬性值像 node ID；也沒有 `a[href*="node-id"]` 連結。

### 沒有測試

已解決的討論串、Sort/Filter 的選項、回覆內容、開啟討論串、Copy link、編輯權限、訪客與未登入的檢視者、其他 UI 語言。

### 與程式碼對照（2026-12-10，main 6683e18）

- `apps/extension/src/adapter/capture-ops.ts:16-27` 以 `[class*="comments_view--outerAnchorContainer"]` 隱藏留言標記；依上面的探查，這個容器還在但已經是空的，標記改畫在 `<clustered-pins>` 的 shadow root 裡。document 層的 CSS 選不到 shadow root 裡的元素，所以現在的規則隱藏不了新的標記。
- `hideOverlays` 只有 `prepareCapture`（`capture-ops.ts:72`）一個呼叫點，`capture`、`snapshot_layer` 與 `survey_thumbnails` 都經過它，所以修一處就涵蓋三個工具。
- `ExplorerCore.showPropertiesTab`（`explorer-core.ts:121-135`）切到 Properties 後不會切回原本的分頁。
- `putViewBack` 依賴「Adapt content for screen readers」設定提供的 mirror；沒開這個設定時，Figloo 無法還原縮放與位置（SECURITY.md 已說明）。
- 每次操作的預算是 15 秒、300 次 UI 操作（`operation.ts:8-9`）。

## 設計

### 工具 `list_comments`

參數：

| 參數 | 預設 | 說明 |
|---|---|---|
| `scope` | `"page"` | `"page"`：只有目前 page 的討論串，以每列的 `#n · <page 名稱>` 與目前 page 名稱比對；`"file"`：面板列出的全部討論串 |
| `limit` | 50 | 最多回傳幾個討論串，上限 200 |
| `authors` | 見待決問題 1 | `false` 時不回傳作者，只回傳「作者 1、作者 2」這類同一次呼叫內一致的代號 |

不帶 `contextId`：留言不屬於某個圖層，工具作用在 `get_anchor` 會用的那個 Figma 分頁（tab）。如果審查時認為應與其他工具一致、要求先有 context，改成選填的 `contextId`。

是否包含已解決的討論串：v1 不提供參數（待決問題 2）。面板的預設狀態是否已經隱藏已解決的討論串，要在 M0 確認；確認不了時，回傳中明講「無法確認是否包含已解決的討論串」，不假裝已過濾。

回傳給 agent 的是精簡文字，不是 JSON 陣列，大小依 `maxOutputBytes` 截斷，與 `fitOverview` 相同：

```text
Comments on page "<page 名稱>": 4 unresolved threads shown (2 unread). Read from Figma's Comments panel; times are as Figma shows them.

#29 · <page 名稱> · <作者> · 2 days ago · unread · 3 replies
<完整內文，保留換行與項目符號>

#27 · <page 名稱> · <作者> · 1 week ago · 0 replies
<完整內文>
…
Not read: replies, resolved threads, and which frame or layer a comment is on.
```

最後一行固定列出 v1 讀不到的東西，避免 agent 把「沒有回覆內容」當成「沒有回覆」。

結果另附欄位（給 MCP 端與測試用，也出現在 `structuredContent`）：`threads`、`complete`（是否讀完面板上的全部列）、`truncated`（是否因輸出大小或 `limit` 截掉）、`unreadable`（有幾列格式不認得）、`resolvedIncluded`（`false` 或 `"unknown"`）、`restored`（分頁、工具、畫面各自是否還原）。

returned refs：v1 沒有 frame 對應，不加入 context 的 `knownRefs`。

### 失敗與限制（大聲失敗）

| 狀況 | 回應 |
|---|---|
| 訪客或未登入，沒有 Comments 分頁 | `UI_NOT_READY`，訊息說明要登入 Figma 才看得到留言 |
| 找不到右側邊欄或 Comments 分頁 | `UI_NOT_READY`，說明 Figma 可能改了介面 |
| 面板出現了，但一列都認不得（例如非英文 UI） | `UI_NOT_READY`，說明目前只支援英文 UI；不回傳空清單 |
| 部分列認不得 | 照常回傳，`unreadable` 計數並在文字中寫明幾列沒讀到 |
| 面板確實是空的（Figma 顯示沒有留言的狀態） | 回傳 0 個討論串，文字寫明「面板顯示沒有留言」 |
| 清單沒讀完就用完 15 秒或 300 次 UI 操作 | 回傳已讀到的部分，`complete: false`，文字寫明還有多少沒讀；不分次續做 |
| 分頁在背景、使用者介入、Stop 或 Esc | 沿用 `TAB_IN_BACKGROUND`、`USER_INTERRUPTED`；中途停止時仍執行還原 |
| 還原分頁、工具或畫面失敗 | 結果照常回傳，`restored` 標明哪一項沒還原，文字提醒使用者 |

不新增錯誤碼。

### extension 的操作

新增 bridge 操作 `list_comments`，在 `apps/extension/src/adapter/comments-ops.ts` 實作，於 `Explorer`（`adapter/ops.ts`）中以 `locked()` 執行，整段期間 Figma 被鎖住，與其他操作相同。

1. 記下目前狀態：右側邊欄選中的分頁、工具列中開啟的工具（Move、Comment 或其他）、畫面（`canvasView()`），以及使用者的選取（`userSelection`，M0 確認切換是否會清掉選取後再決定是否需要）。
2. 切到 Comments 分頁：把 `showPropertiesTab` 一般化為「切到指定分頁，回傳還原函式」（見下）。等 `[aria-label="Comments panel"]` 出現。
3. 讀列：以 `button[data-card-main-action]` 找列，依無障礙結構解析每列。全文取自列中的文字節點而非畫面上的截斷文字；`aria-label` 中的「Unread comment thread」判斷未讀，`N reply|replies` 判斷回覆數。以 `#n` 去重。
4. 清單是虛擬化時：捲動面板的捲動容器，每次捲動後等新列出現，直到捲到底、達到 `limit`，或用完預算。`run()` 的預算與 `BackgroundPause` 照常適用。
5. 還原：在 `finally` 中依序切回原本的分頁、切回原本的工具、`putViewBack`（只在畫面確實被移動過、且有 mirror 時），必要時 `restoreSelection`。Stop 之後也要執行，與 `holding()` 的用法相同。
6. 不點開任何討論串、不點標記、不在搜尋框輸入、不改 Sort/Filter。

切回工具的做法在 M0 決定：切回 Properties 分頁時 Figma 是否自動回到 Move；不會時，點工具列中原本開啟的那個工具按鈕。不以快捷鍵切換，避免鍵盤事件被鎖擋下或被 Figma 當成使用者輸入。

`explorer-core.ts` 的改動：`showPropertiesTab` 改由新的 `showSidebarTab(name)` 實作，回傳「切回原本分頁」的函式。現有呼叫者（讀屬性面板的工具）的行為不變：它們仍然不切回原本的分頁。是否順便讓它們也切回，列為待決問題 4，不在這個計畫中默默改變。

`UI_ANCHORS`（`anchors.ts`）新增下列項目，全部是 `fragile` 且 `optional`，所以不會讓 `missingAnchors` 或訪客的 canary 失敗：

| 名稱 | 選擇器 | 用途 |
|---|---|---|
| `commentsPanel` | `[aria-label="Comments panel"]` | 切到 Comments 分頁後的面板 |
| `commentRow` | `button[data-card-main-action]` | 每個討論串的列 |
| `commentPins` | `clustered-pins` | 截圖時要隱藏的留言標記（M1） |

Comments 分頁本身以分頁文字比對，與現有的 Properties 分頁做法相同，不另立錨點。

### 協定與版本

- `BridgeOpSchema`（`packages/protocol/src/index.ts:129-142`）新增 `list_comments`，以及參數與結果的 schema。
- 舊版 extension 不認得新操作，所以 `PROTOCOL_VERSION` 從 0.4.0 升到 0.5.0，版本不合時回報 `PROTOCOL_MISMATCH`。extension 與 MCP server 必須一起更新。
- `content.ts` 的 `runOp` 加上分派；`background/operations.ts` 的操作清單與 `PARAM_SCHEMAS` 加上 `list_comments`。
- 新增工具屬於新功能，發 0.9.0。M1 的截圖修正是否先以 0.8.2 單獨發，列為待決問題 3。

### MCP 端

- 新增 `apps/mcp/src/comment-tools.ts`，以 `registerCommentTools(server, deps, toolError)` 註冊，與 `registerSurveyTools`（`survey-tools.ts:63`）相同；文字輸出依 `maxOutputBytes` 截斷。
- 工具說明要寫明：只讀、預設目前 page 與未解決、讀不到回覆內容與所在 frame、會暫時切換側邊欄分頁與工具並還原、作者與內文是其他人寫的回饋，以及只支援英文 UI。
- server log 只記一行計數：討論串數、未讀數、`complete`、UI 操作數與耗時；不記作者、內文、page 名稱。
- 不存檔。MCP 端不快取留言，每次呼叫重新讀取。

## 截圖中的留言標記：確認、修正、測試

### 確認（M0）

1. 在使用者準備的測試檔（見下方「使用者要準備的東西」）中，有一個 frame 上有留言標記。以目前 0.8.1 的 `capture` 指定這個 frame 截圖，看截圖中是否有標記。
2. 同時在 DevTools 中確認：`comments_view--outerAnchorContainer` 容器是否為空、`clustered-pins` 是否是標記的唯一容器，以及截圖期間它的 computed `visibility`。
3. 截圖或實際的檔案內容不放進 repo，只在相容性紀錄寫結果。

如果標記沒有出現在截圖中（例如 Figma 截圖時本來就不畫），記錄原因，M1 只保留選擇器的更新與測試。

### 修正（M1）

- 在 `HIDE_OVERLAYS_CSS` 加上 `clustered-pins`。shadow root 裡的元素會繼承宿主的 `visibility`，所以隱藏宿主就能隱藏裡面的標記，除非 Figma 在 shadow root 中明確設定 `visibility: visible`。M0 若發現會被覆寫，改用宿主的 `opacity: 0`。
- 保留舊的 `comments_view--outerAnchorContainer` 規則：沒有成本，Figma 若在某些情況（例如舊版或不同權限）仍用它，也還隱藏得到。
- 不用 `display: none`：可能讓 Figma 重新計算標記的版面，截完後位置跳動。
- 註解與相容性紀錄寫上 2026-12-10 的發現。

### 測試

- 單元測試（`apps/extension/test/capture-overlays.test.ts`）：在 happy-dom 中建立 `<clustered-pins>`，以 `attachShadow({ mode: "open" })` 放進 `figma-pinnable-comment-pin`；確認 `hideOverlays` 後宿主與 shadow root 中的標記 computed `visibility` 為 hidden、移除後恢復，畫布不受影響。happy-dom 對 shadow DOM 中繼承樣式的計算是否正確，要先驗證；不正確時只驗證宿主，並在測試註解寫明。
- 標記的 fixture 只放結構與佔位文字，例如作者「Tester A」、內文「Sample feedback」、ID 改為 `0000000001`。
- 真實的 Figma：M0 的那個 frame 用修正後的版本再截一次，`capture`、`snapshot_layer`、`survey_thumbnails` 各一次，截圖中沒有標記；截完後標記恢復顯示。
- 登入版 canary：開啟測試檔後，確認 `clustered-pins` 存在且 shadow root 中有至少一個 `figma-pinnable-comment-pin`，代表修正依賴的結構還在；截圖後確認宿主沒有殘留隱藏樣式。截圖中是否真的沒有標記，canary 不以像素判斷，改由發版前的手動檢查負責。

## 使用者要準備的東西

一個專用的測試 Figma 檔，由 canary 的測試帳號以外的帳號建立並留言，再分享給 canary 帳號「can view」。內容全部是假資料：

| 種類 | 內容 | 用來驗證 |
|---|---|---|
| 1. 未讀、無回覆 | 一則單段文字，例如「Sample feedback: spacing」 | 未讀標記、0 replies |
| 2. 已讀、有回覆 | 一則留言加 2 則回覆，canary 帳號先開啟過一次 | 回覆數、已讀 |
| 3. 已解決 | 一則留言，留完後標為 resolved | 預設是否排除、`resolvedIncluded` |
| 4. 長內文 | 多段文字加項目清單，長到在面板上被「…」截斷 | 全文、項目符號 |

另外：

- 第 1 到 4 種都放在 page A，其中至少一則釘在某個 frame 上（M0 與 M1 截圖用）；page B 另放一則，驗證 `scope: "page"` 的過濾。
- 為了驗證虛擬化，再放約 40 則短留言（可以由 agent 提供文字，使用者貼上），讓面板需要捲動。這一步可以等 M2 確認 17 則以上的行為後再決定要不要。
- 連結放在 `tests/integration/.env.local`（git 已忽略），新變數 `FIGLOO_CANARY_COMMENTS_URL`；不寫進 repo。
- 留言者的顯示名稱用「Tester A」這類假名，這樣 fixture 與 canary 的輸出都不會帶到真人姓名。

## 里程碑

每個里程碑完成後先不 commit，回報結果，等使用者同意後再 commit。不 push、不發 PR，直到使用者另外指示。

### M0：在測試檔上確認（不改程式）

- 使用者建立測試檔後，在瀏覽器前景開啟；以 DevTools 確認下列事項並寫進相容性紀錄：
  - 0.8.1 的截圖是否拍進標記（見上）。
  - 切回 Properties 分頁時，工具是否自動回到 Move；切到 Comments 時選取是否被清掉。
  - 面板預設是否隱藏已解決的討論串；Sort/Filter 的選項名稱（只看，不改）。
  - 捲動面板是否會把討論串標為已讀。
  - 40 則以上時清單是否虛擬化、捲動容器是哪個元素。
  - 訪客開啟時有沒有 Comments 分頁。
- 從面板與標記擷取 fixture：`tests/fixtures/figma-comments-panel.html` 與 `tests/fixtures/figma-comment-pins.html`。存檔前把所有文字、作者、ID 換成佔位值，並以 `grep` 確認沒有真實名稱或檔案 key。

驗證：相容性紀錄的每一項都標明「確認」或「未能確認」；fixture 經使用者看過再 commit。

### M1：截圖不拍進新的留言標記

內容與驗證見上方「截圖中的留言標記」。

### M2：extension 的 `list_comments`

- 協定：新操作、參數與結果 schema、`PROTOCOL_VERSION` 0.5.0。
- `comments-ops.ts`、`showSidebarTab`、`UI_ANCHORS`、`content.ts` 與 `background/operations.ts` 的分派。

驗證（單元測試，happy-dom 載入 M0 的 fixture）：

- 解析：編號、page、作者、相對時間、全文（含項目清單，取無障礙文字而非截斷文字）、回覆數（0、1 reply、N replies）、未讀與已讀。
- `scope: "page"` 過濾掉 page B；`limit` 截斷並標 `truncated`。
- 認不得的列計入 `unreadable`；全部認不得時回 `UI_NOT_READY`；空面板回傳 0 並寫明。
- 找不到 Comments 分頁時，訪客與非訪客的訊息不同。
- 還原：結束與 Stop 之後都切回原本的分頁與工具；原本就在 Comments 分頁時不切換也不切回。
- 虛擬化：以假的捲動容器模擬分批渲染，確認去重、捲到底停止、預算用完時 `complete: false`。
- 協定測試：舊版 extension 遇到新版 server 時回報 `PROTOCOL_MISMATCH`。

### M3：MCP 的 `list_comments`

- `comment-tools.ts`：參數驗證、文字輸出、大小截斷、`authors: false` 的代號、log 只有計數。
- 重新產生 `docs/mcp-tools.md` 與 `tests/skill-eval/evals/mocks/figloo/_tools.json`（`tool-docs.test.ts` 會檢查）。

驗證：

- 以 `startBridge` 與 `openFakeExtension` 跑完整鏈路：正常、空面板、部分認不得、`complete: false`、`UI_NOT_READY`、`USER_INTERRUPTED`。
- 輸出大小：200 則長留言時不超過 `maxOutputBytes`，並寫明被截斷。
- log 測試：輸出中不含 fixture 的作者與內文字串。
- 確認沒有任何檔案寫到 `~/.figloo/`。

### M4：真實 Figma、canary、skill、文件與發版

- 在測試檔上實測：page A 與 `scope: "file"` 的結果、耗時與 UI 操作數、結束後的分頁、工具、畫面與選取；40 則以上的情況。
- 登入版 canary（`tests/canary/signed-in.mjs`）：設定了 `FIGLOO_CANARY_COMMENTS_URL` 時，呼叫 `list_comments`，只印出計數（討論串數、未讀數、有回覆的數量、`complete`、`unreadable`），斷言數量符合測試檔、`unreadable` 為 0、分頁回到 Properties、工具回到 Move；不印作者與內文。沒設定時略過並印出「skipped」。另加 M1 的標記結構檢查。
- 訪客 canary（每日 CI）：只確認 `list_comments` 回報 `UI_NOT_READY` 與登入的提示，不讀任何留言。M0 若發現訪客其實看得到留言，改為只確認不報錯，並重新討論隱私影響。
- figloo-implement skill 新增一小節：留言是設計師與 PM 的回饋，和畫布上的文字註解不同；可能已過時、可能已在設計中處理；引用時標明是留言與編號；要不要依留言修改實作，先問使用者；不把留言內容寫進程式碼註解或 commit。skill 的 description 加上 `list_comments`。
- Skill 評估：在 `tests/skill-eval/` 加一個案例：使用者要求「看看設計師留了什麼回饋再實作」時，agent 呼叫 `list_comments`，並在依留言改動前先詢問使用者。
- 文件：見下一節。
- 發版前：單元測試與 typecheck、`pnpm package`、`pnpm test:release`、登入版 canary（提醒使用者執行）。

## 文件與版本

| 文件 | 改動 |
|---|---|
| `docs/mcp-tools.md`、`_tools.json` | 由 server 重新產生 |
| README 與 README.zh-TW 的工具表 | 加上 `list_comments` |
| README 與 README.zh-TW 的「Privacy and security」 | 留言是他人寫的內容與姓名，會交給 agent 與其模型供應商；Figloo 不存檔 |
| SECURITY.md | 「The extension」一節中「Figloo never edits the design」那段加上「切換側邊欄分頁與工具，並切回」；「Where design content goes」加上留言；「Data on your machine」註明留言不存檔、log 不含留言 |
| `docs/compatibility/` | 新的相容性紀錄（M0 到 M4 的發現），README 的相容性表加上留言面板（英文 UI、登入、檢視權限） |
| 疑難排解（中英） | `list_comments` 的 `UI_NOT_READY` 情境：訪客、非英文 UI |
| CHANGELOG.md | 0.9.0：新增 `list_comments`；修正截圖中的留言標記；協定升到 0.5.0，extension 與 server 須一起更新 |
| ROADMAP.md | 0.9.0 一節；v1 之後的候選：留言對應 frame、已解決的討論串、其他 UI 語言 |
| 版本 | `docs/development.md:28-32` 的五處：manifest、三個 `package.json`、plugin.json（版本與 bundle URL） |

可以另外處理、不在這個計畫中修的既有問題：

- SECURITY.md 與 README 的資料表沒有列出 `~/.figloo/surveys/`。
- CHANGELOG.md 最底下的 `[Unreleased]` 比較連結仍是 `v0.4.1...HEAD`。

## 隱私的決定

- 預設只讀目前 page、未解決的討論串，讀取量最小。
- 提供不回傳作者姓名的選項（預設值見待決問題 1）。
- 不存檔、不快取；MCP 與 extension 都不把留言寫到磁碟。
- log、Diagnostics、錯誤訊息與 canary 輸出都不含作者、內文與 page 名稱，只有計數與錯誤碼。
- 時間只回傳畫面上的相對時間，不推算絕對時間。
- 不讀回覆內容，減少他人文字的外流。
- 工具說明、README 與 SECURITY.md 都寫明：留言含他人的姓名與文字，會交給 agent 與其模型供應商。
- fixture 與測試只用假資料。

## 風險

| 風險 | 緩解 |
|---|---|
| Figma 改介面：雜湊 class、英文的 `aria-label` | 以 `data-card-main-action` 與 ARIA 結構為主；錨點標為 fragile；認不得就大聲失敗；登入版 canary 檢查 |
| 只支援英文 UI | 認不得時回 `UI_NOT_READY` 並說明；其他語言列入 ROADMAP |
| 切到 Comment 模式後沒切回，使用者點畫布變成新增留言 | 在 `finally` 中還原，Stop 之後也執行；還原失敗時在結果中提醒使用者 |
| 捲動或讀取把討論串標為已讀 | M0 確認；會的話只讀已渲染的列，`complete: false`，不捲動 |
| 清單虛擬化，討論串多時超過 15 秒或 300 次 UI 操作 | `limit` 預設 50；用完預算時回傳部分結果並標明；不做分次續做，除非實測需要 |
| 已解決的討論串混進結果而不自知 | M0 確認預設狀態；無法確認時 `resolvedIncluded: "unknown"` 並寫明 |
| 他人的姓名與文字送到模型供應商 | 見「隱私的決定」 |
| 相對時間不精確 | 原樣回傳，工具說明寫明 |
| 協定升版後 extension 與 server 必須一起更新 | `PROTOCOL_MISMATCH` 說明要更新哪一邊；CHANGELOG 註明 |
| shadow DOM 標記的隱藏在 happy-dom 中測不準 | 真實 Figma 手動驗證；canary 檢查結構 |
| 編輯權限下的面板與行為不同 | 沒有驗證，寫進相容性紀錄的「沒有驗證」；Figloo 本來就以檢視權限為主 |

## 規模估計

| 部分 | 估計 |
|---|---|
| extension：`comments-ops.ts`、分頁切換的一般化、錨點、分派 | 約 250 到 350 行，加測試約 300 行 |
| 截圖修正 | 約 5 行，加測試約 40 行 |
| 協定 | 約 40 行 |
| MCP：`comment-tools.ts` | 約 150 行，加測試約 200 行 |
| canary、skill、評估、文件 | 約 10 個檔案 |
| 工作量 | M0 需要使用者約 30 分鐘準備測試檔；M1 到 M4 約 2 到 3 個工作階段 |

## 待決問題

1. **作者姓名的預設值**：`authors` 預設回傳（回饋的出處對判斷有用），還是預設不回傳（隱私優先，要時再開）？
2. **已解決的討論串**：v1 完全不提供，還是加一個 `includeResolved`（預設 false）？加的話要改 Sort/Filter，必須確保改回原本的設定。
3. **協定升版與發版時機**：截圖修正不改協定，可以先以 0.8.2 單獨發；或者與 `list_comments` 一起在 0.9.0 發（協定 0.5.0）。
4. **`showPropertiesTab` 不切回原本分頁的既有問題**：是否在這次一起修，讓讀屬性面板的工具也切回原本的分頁？會改變現有工具的行為。
5. **是否需要 `contextId`**：目前設計不需要；若要與其他工具一致，改為選填。
6. **虛擬化的測試資料**：是否請使用者在測試檔放約 40 則留言，或等 M2 確認需要再說。
