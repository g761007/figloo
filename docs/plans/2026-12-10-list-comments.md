# 讀取 Figma 留言：`list_comments`，以及截圖不拍進新的留言標記

日期：2026-12-10
狀態：計畫，使用者已於 2026-12-10 審閱並決定待決問題；尚未實作
依據：2026-12-10 在使用者私人檔案上的探查（檢視權限、英文 UI、Dia 瀏覽器），以及 Critic 對 main（0.8.1，6683e18）的唯讀審查

## 使用情境

設計師與 PM 把回饋留在 Figma 的留言裡：「這個間距改成 16」「空狀態還沒定案」「按鈕文案以這則為準」。工程師請 agent 實作畫面時，這些回饋常常比畫布更新，卻不在圖層面板，也不在快照裡。目前 agent 只能請使用者自己去翻留言、再貼回對話。

`list_comments` 讓 agent 直接讀 Figma 右側邊欄的 Comments 面板，列出目前 page 未解決的討論串，交給 agent 與使用者一起判斷哪些和手上的工作有關。

## 使用者的決定，2026-12-10

1. 作者姓名：`authors` 預設回傳姓名，`authors: false` 時不回傳。2026-12-10 條款風險審閱後改為：`list_comments` 預設關閉（`~/.figloo/config.json` 的 `"comments": true` 開啟），`authors` 預設為 false，見相容性紀錄。
2. 已解決的討論串：v1 沒有 `includeResolved`。
3. 發版：截圖的留言標記修正先單獨發 0.8.2，不改協定；`list_comments` 之後在 0.9.0 發，協定升到 0.5.0。
4. 分頁還原：這一輪修正 `showPropertiesTab`，讓它切回原本的側邊欄分頁；與一般化的分頁切換一起在 0.9.0 發。
5. `contextId`：`list_comments` 不接受 `contextId`；之後需要時再加成選填。
6. 虛擬化的測試資料：不準備 40 則留言的測試資料。
7. 沒有測試用的 Figma 檔：使用者不建立放假留言的專用測試檔。凡是原本依賴測試檔的步驟，改用使用者既有、已經有留言的真實檔案，以唯讀、只記結構的方式進行，見「沒有測試檔時的做法」。

## 目標與非目標

目標：

- 新的唯讀工具 `list_comments`，讀 Figma 網頁介面右側邊欄的 Comments 面板。
- 預設只讀目前 page、未解決的討論串。
- 每個討論串回傳：編號（例如 `#29`）、page 名稱、作者（照畫面顯示）、時間（照畫面顯示的相對時間，例如「2 days ago」）、完整內文、回覆數、未讀標記。
- 讀完後還原使用者原本的側邊欄分頁、工具與畫面。
- 先行修正（0.8.2）：`capture`、`snapshot_layer` 與 `survey_thumbnails` 的截圖不再拍進新版的留言標記。

非目標：

- 不把留言對應到 frame 或圖層。探查中，面板的列與畫布上的標記都沒有 node ID（見下方「探查結果」），v1 不做。
- 不讀回覆的內容，只讀回覆數。
- 不讀已解決的討論串，也不提供開啟它們的參數（決定 2）。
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

## 沒有測試檔時的做法

使用者不建立測試檔（決定 7）。所有在真實 Figma 上的確認，都在使用者既有、已經有留言的檔案上進行，條件如下：

- 檢視權限，唯讀：不新增、不回覆、不解決留言，不開啟討論串，不改 Sort/Filter 與 Settings。
- 只記結構：tag、class（含雜湊後綴）、屬性名稱與白名單內的屬性值（`data-testid`、`role`、`aria-hidden`、`data-card-main-action` 這類固定值）、元素的位置與大小、數量，以及錯誤碼。
- 永遠不記：留言內文、作者姓名、頭像網址、留言 ID、page 名稱與檔案名稱、檔案 key 與連結。commit、文件、log、canary 輸出與給 coordinator 的回報都適用。需要指稱時用「檔案 X」「page 1」「討論串 1」。

### 結構傾印（M0 新增的開發工具）

為了讓「只記結構」不靠人工自律，M0 先寫一段結構傾印的程式碼 `tests/canary/comments-structure.js`，使用者在 DevTools 的 Console 貼上執行，輸出 JSON：

- 走訪 Comments 面板與 `clustered-pins` 的 shadow root。
- 以白名單輸出：tag、class、屬性名稱；屬性值只輸出白名單中的固定值，其餘一律換成 `<len:N>`。
- 文字節點只輸出 `<text:N>`（長度）。`aria-label` 只輸出它符合哪一個已知的英文樣板（例如 `Select comment by …, …, Unread comment thread, N replies`）與各段的長度，不輸出內容。
- `id`、`src`、`href`、`style` 中的網址一律換掉；`style` 只保留 `transform` 的數值。
- 計數：列數、未讀列數、有回覆的列數、標記數，以及工具列「Comment (N unread)」的 N。

這個程式碼有自己的單元測試：以放了哨兵字串（例如 `SENTINEL-TEXT`、`SENTINEL-AUTHOR`、假的頭像網址）的 fixture 執行，斷言輸出中找不到任何哨兵字串。使用者執行後先自己看過輸出，再交給實作者。

### 在既有檔案上確認不了的事

| 事項 | 原因 | 計畫的處理 |
|---|---|---|
| 已解決的討論串 | 檔案裡不一定有，也不能為了測試去解決別人的留言 | 檔案裡有的話，只記面板預設是否列出它（數量）；沒有的話，`resolvedIncluded` 回傳 `"unknown"`，文字寫明「無法確認是否包含已解決的討論串」。工具說明與相容性紀錄寫明未驗證 |
| 回覆的格式 | 有回覆的討論串可能很少，看不到「1 reply」與「N replies」兩種 | 解析以樣板 `N reply\|replies` 處理，單元測試涵蓋兩種；真實檔案上沒看到的那一種，寫進「沒有驗證」 |
| 虛擬化 | 既有檔案只有十幾則，面板不需要捲動；使用者也不準備 40 則的資料（決定 6） | 實作捲動讀取，只以單元測試的假捲動容器驗證；真實 Figma 上沒有驗證，寫進相容性紀錄。另外以面板捲動容器的 `scrollHeight > clientHeight` 判斷「還有沒渲染的列」，讀不完時回 `complete: false`，不假裝讀完 |
| 捲動是否把討論串標為已讀 | 面板不需要捲動時無從觀察 | 讀取前後比對工具列「Comment (N unread)」的 N；N 變少就是有討論串被標為已讀，canary 會失敗。需要捲動的情況未驗證 |
| 長內文與項目清單 | 檔案裡不一定有被截斷的長留言或項目清單 | 結構傾印記錄有沒有清單元素（`ul`/`li` 或 `role=list`）與文字長度；沒有的話，以手寫 fixture 涵蓋並寫明未在真實 Figma 驗證 |
| `scope: "page"` 的過濾 | 檔案的留言不一定分布在多個 page | 比對 `scope: "page"` 與 `scope: "file"` 的數量；只有一個 page 有留言時，寫明過濾未在真實 Figma 驗證 |
| 未讀與已讀兩種狀態 | 取決於使用者當下的未讀狀態；不能開啟討論串來改變它 | 未讀數不超過工具列的 N（N 也算未讀的回覆，M4 確認兩者不相等）；只有其中一種時寫明 |
| 截圖中的標記 | 需要一個畫面上有標記的 frame | 使用者在既有檔案中挑一個有標記的 frame，見「截圖中的留言標記」 |

## 設計

### 工具 `list_comments`

參數：

| 參數 | 預設 | 說明 |
|---|---|---|
| `scope` | `"page"` | `"page"`：只有目前 page 的討論串，以每列的 `#n · <page 名稱>` 與目前 page 名稱比對；`"file"`：面板列出的全部討論串 |
| `limit` | 50 | 最多回傳幾個討論串，上限 200 |
| `authors` | `true` | `false` 時不回傳作者，改為「作者 1、作者 2」這類同一次呼叫內一致的代號（決定 1） |

不接受 `contextId`（決定 5）：留言不屬於某個圖層，工具作用在 `get_anchor` 會用的那個 Figma 分頁（tab）。

沒有 `includeResolved`（決定 2）。面板預設是否已隱藏已解決的討論串，以 M0 能確認的程度為準；確認不了時，回傳中明講「無法確認是否包含已解決的討論串」，不假裝已過濾。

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

結果另附欄位（給 MCP 端與測試用，也出現在 `structuredContent`）：`threads`、`complete`（是否讀完面板上的全部列）、`truncated`（是否因輸出大小或 `limit` 截掉）、`unreadable`（有幾列格式不認得）、`resolvedIncluded`（`false` 或 `"unknown"`）、`restored`（分頁、工具、畫面各自是否還原）。`authors: false` 時，`structuredContent` 也不含姓名。

returned refs：v1 沒有 frame 對應，不加入 context 的 `knownRefs`。

### 失敗與限制（大聲失敗）

| 狀況 | 回應 |
|---|---|
| 訪客或未登入，沒有 Comments 分頁 | `UI_NOT_READY`，訊息說明要登入 Figma 才看得到留言 |
| 找不到右側邊欄或 Comments 分頁 | `UI_NOT_READY`，說明 Figma 可能改了介面 |
| 面板出現了，但一列都認不得（例如非英文 UI） | `UI_NOT_READY`，說明目前只支援英文 UI；不回傳空清單 |
| 部分列認不得 | 照常回傳，`unreadable` 計數並在文字中寫明幾列沒讀到 |
| 面板確實是空的（Figma 顯示沒有留言的狀態） | 回傳 0 個討論串，文字寫明「面板顯示沒有留言」 |
| 面板還有沒渲染的列，或沒讀完就用完 15 秒或 300 次 UI 操作 | 回傳已讀到的部分，`complete: false`，文字寫明沒讀完；不分次續做 |
| 分頁在背景、使用者介入、Stop 或 Esc | 沿用 `TAB_IN_BACKGROUND`、`USER_INTERRUPTED`；中途停止時仍執行還原 |
| 還原分頁、工具或畫面失敗 | 結果照常回傳，`restored` 標明哪一項沒還原，文字提醒使用者 |

不新增錯誤碼。錯誤訊息不含留言內容、作者或 page 名稱。

### extension 的操作

新增 bridge 操作 `list_comments`，在 `apps/extension/src/adapter/comments-ops.ts` 實作，於 `Explorer`（`adapter/ops.ts`）中以 `locked()` 執行，整段期間 Figma 被鎖住，與其他操作相同。

1. 記下目前狀態：右側邊欄選中的分頁、工具列中開啟的工具（Move、Comment 或其他）、工具列「Comment (N unread)」的 N、畫面（`canvasView()`），以及使用者的選取（`userSelection`，M0 確認切換是否會清掉選取後再決定是否需要）。
2. 切到 Comments 分頁：以一般化的 `showSidebarTab("Comments")` 切換（見下）。等 `[aria-label="Comments panel"]` 出現。
3. 讀列：以 `button[data-card-main-action]` 找列，依無障礙結構解析每列。全文取自列中的文字節點而非畫面上的截斷文字；`aria-label` 中的「Unread comment thread」判斷未讀，`N reply|replies` 判斷回覆數。以 `#n` 去重。
4. 面板的捲動容器還有沒渲染的列時：捲動、等新列出現，直到捲到底、達到 `limit`，或用完預算。`run()` 的預算與 `BackgroundPause` 照常適用。這一步只有單元測試的驗證（見「在既有檔案上確認不了的事」）。
5. 還原：在 `finally` 中依序切回原本的分頁、切回原本的工具、`putViewBack`（只在畫面確實被移動過、且有 mirror 時），必要時 `restoreSelection`。Stop 之後也要執行，與 `holding()` 的用法相同。
6. 不點開任何討論串、不點標記、不在搜尋框輸入、不改 Sort/Filter 與 Settings。

切回工具的做法在 M0 決定：切回原本的分頁時 Figma 是否自動回到 Move；不會時，點工具列中原本開啟的那個工具按鈕。不以快捷鍵切換，避免鍵盤事件被鎖擋下或被 Figma 當成使用者輸入。

### 側邊欄分頁的切換與還原（決定 4）

- `explorer-core.ts` 新增 `showSidebarTab(name)`：切到指定分頁，回傳「切回原本分頁」的函式；原本就在該分頁時不切換，回傳的函式什麼都不做。
- `showPropertiesTab` 改由 `showSidebarTab("Properties")` 實作，並修正它不切回原本分頁的問題：讀屬性面板的操作結束時（包括 Stop 之後），在 `finally` 中切回使用者原本的分頁。多步驟的工具（例如 `snapshot_layer` 的逐層讀取、`inspect_nodes` 的多個圖層）在同一個操作內只切換一次、結束時切回一次，不在每一步之間來回切換。
- 這會改變現有工具的行為：使用者原本停在 Comments 分頁時，呼叫 `inspect_nodes` 之後會回到 Comments，而不是留在 Properties。CHANGELOG 0.9.0 寫明。
- 與 `list_comments` 一起在 0.9.0 發，不放進 0.8.2。

`UI_ANCHORS`（`anchors.ts`）新增下列項目，全部是 `fragile` 且 `optional`，所以不會讓 `missingAnchors` 或訪客的 canary 失敗：

| 名稱 | 選擇器 | 用途 |
|---|---|---|
| `commentsPanel` | `[aria-label="Comments panel"]` | 切到 Comments 分頁後的面板 |
| `commentRow` | `button[data-card-main-action]` | 每個討論串的列 |
| `commentPins` | `clustered-pins` | 截圖時要隱藏的留言標記 |

`commentPins` 的錨點與 M1 的截圖修正無關，隨 0.9.0 加入；0.8.2 不動 `UI_ANCHORS`。Comments 分頁本身以分頁文字比對，與現有的 Properties 分頁做法相同，不另立錨點。

### 協定與版本

- 0.8.2：只有截圖修正，不改協定（`PROTOCOL_VERSION` 維持 0.4.0），0.8.1 的 server 與 extension 可以互通。
- 0.9.0：`BridgeOpSchema`（`packages/protocol/src/index.ts:129-142`）新增 `list_comments`，以及參數與結果的 schema。舊版 extension 不認得新操作，所以 `PROTOCOL_VERSION` 從 0.4.0 升到 0.5.0，版本不合時回報 `PROTOCOL_MISMATCH`；extension 與 MCP server 必須一起更新。
- `content.ts` 的 `runOp` 加上分派；`background/operations.ts` 的操作清單與 `PARAM_SCHEMAS` 加上 `list_comments`。

### MCP 端

- 新增 `apps/mcp/src/comment-tools.ts`，以 `registerCommentTools(server, deps, toolError)` 註冊，與 `registerSurveyTools`（`survey-tools.ts:63`）相同；文字輸出依 `maxOutputBytes` 截斷。
- 工具說明要寫明：只讀、預設目前 page 與未解決、讀不到回覆內容與所在 frame、會暫時切換側邊欄分頁與工具並還原、作者與內文是其他人寫的回饋（可以 `authors: false` 不回傳姓名），以及只支援英文 UI。
- server log 只記一行計數：討論串數、未讀數、`complete`、UI 操作數與耗時；不記作者、內文、page 名稱。
- 不存檔。MCP 端不快取留言，每次呼叫重新讀取。

## 截圖中的留言標記：確認、修正、測試（0.8.2）

### 確認（M0）

沒有測試檔，所以在使用者既有的檔案上做，由人看圖判斷：

1. 使用者在既有檔案中挑一個畫面上有留言標記的 frame（標記只渲染在畫面附近，所以要確定截圖範圍內看得到標記）。
2. 使用者在自己的 agent 對話中，以 0.8.1 對這個 frame 呼叫 `capture`，自己看截圖中有沒有標記。這張截圖和平常使用 Figloo 讀這個檔案時一樣，會交給那個 agent 與其模型供應商；使用者不想這樣時，改為截圖前後在 Figma 畫面上目視比對。
3. 使用者執行結構傾印，確認 `comments_view--outerAnchorContainer` 容器是否為空、`clustered-pins` 是否是標記的唯一容器、標記的數量。
4. 交給實作者與寫進相容性紀錄的只有：「修正前截圖有／沒有標記」、結構傾印的輸出、標記數量。截圖、檔案名稱、frame 名稱都不進 repo，也不出現在回報中。

如果標記沒有出現在截圖中（例如 Figma 截圖時本來就不畫），記錄原因，M1 只保留選擇器的更新與測試。

### 修正（M1）

- 在 `HIDE_OVERLAYS_CSS` 加上 `clustered-pins`。shadow root 裡的元素會繼承宿主的 `visibility`，所以隱藏宿主就能隱藏裡面的標記，除非 Figma 在 shadow root 中明確設定 `visibility: visible`。M0 若發現會被覆寫，改用宿主的 `opacity: 0`。
- 保留舊的 `comments_view--outerAnchorContainer` 規則：沒有成本，Figma 若在某些情況仍用它，也還隱藏得到。
- 不用 `display: none`：可能讓 Figma 重新計算標記的版面，截完後位置跳動。
- 註解與相容性紀錄寫上 2026-12-10 的發現。

### 測試

- 單元測試（`apps/extension/test/capture-overlays.test.ts`）：在 happy-dom 中建立 `<clustered-pins>`，以 `attachShadow({ mode: "open" })` 放進 `figma-pinnable-comment-pin`；確認 `hideOverlays` 後宿主與 shadow root 中的標記 computed `visibility` 為 hidden、移除後恢復，畫布不受影響。happy-dom 對 shadow DOM 中繼承樣式的計算是否正確，要先驗證；不正確時只驗證宿主，並在測試註解寫明。標記以手寫 markup 建立（見「單元測試的 fixture」），作者「Tester A」、內文「Sample feedback」、ID `0000000001`。
- 真實的 Figma：使用者以 M0 挑的同一個 frame，用修正後的版本再做一次 `capture`、`snapshot_layer` 與 `survey_thumbnails`（`survey_thumbnails` 需要先 `survey_frames`，範圍只選這個 frame），自己看截圖中沒有標記、截完後 Figma 畫面上的標記恢復顯示。回報只寫「有／沒有」。
- 登入版 canary：見「canary」。

### 0.8.2 的發版

- CHANGELOG 0.8.2（Fixed：截圖不再拍進新版的留言標記）、ROADMAP 的目前版本、五處版本號（`docs/development.md:28-32`）、相容性紀錄。
- 發版前：單元測試與 typecheck、`pnpm package`、`pnpm test:release`、登入版 canary（提醒使用者執行）。

## 單元測試的 fixture

選擇：**(a) 依探查結構手寫的 markup，放假資料**，結構以 M0 的結構傾印為依據。

做法：

- `tests/fixtures/figma-comments-panel.html`：Comments 分頁與面板、搜尋框、Sort/Filter 與 Settings 按鈕、捲動容器，以及數列討論串。每列的 tag、class（含傾印到的雜湊後綴）、屬性名稱與絕對定位的方式照抄結構傾印；文字全部是佔位值：作者「Tester A」「Tester B」，page「Page 1」「Page 2」，內文「Sample feedback 1」，時間「2 days ago」。
- 涵蓋的情況是手寫的，不受既有檔案有什麼限制：未讀與已讀、0／1 reply／N replies、多段文字與項目清單、被截斷的長內文、兩個 page、一列格式不認得、空面板。
- 標記的 fixture 在測試中以 `attachShadow` 建立，不另存檔案。
- 自動檢查：一個測試讀這些 fixture，斷言每個文字節點與 `aria-label` 都只由佔位詞彙組成（`Tester [A-Z]`、`Page \d+`、`Sample …`、相對時間、數字與 Figma 的固定英文字樣），且沒有 `http` 網址、沒有 10 位數的 ID。新增的 fixture 文字不在詞彙表中就失敗，逼人有意識地加進詞彙表。

為什麼不選 (b)（擷取真實 markup 再清洗）：

- repo 將公開（見開源前的清理規則），清洗是黑名單：要清掉的有文字節點、`aria-label`、`title`、頭像網址、留言 ID、`style` 裡的網址、shadow root 裡的同樣東西，以及 Figma 之後可能新增、我們沒想到的屬性。漏一個就是把別人的姓名或留言 commit 進公開的歷史，事後清除要改寫歷史。
- (a) 加上結構傾印是白名單：真實資料從頭到尾不經過會被 commit 的路徑。

忠實度的代價：

- 手寫的 markup 可能漏掉 Figma 實際有、但結構傾印沒傳達清楚的東西，例如包在中間的容器、只在特定狀態出現的屬性、文字節點的切分方式（同一段內文被拆成幾個節點）。單元測試通過不代表在真實 Figma 上能讀。
- 緩解：fixture 的結構照抄結構傾印而不是憑記憶；fixture 檔頭註明依據的傾印日期；真實結構的最後一道把關是登入版 canary 與 M4 在既有檔案上的實測，fixture 只負責邏輯。Figma 改版時先重跑結構傾印，再更新 fixture。

## canary

### 登入版 canary（`tests/canary/signed-in.mjs`，本機手動執行）

- 檔案的選擇：使用者從 canary 帳號看得到、而且已經有留言的既有檔案中挑一個。如果目前 canary 用的檔案（`FIGLOO_CANARY_FIGMA_URL`）本來就有留言，直接沿用；否則把另一個檔案的連結放在新的變數 `FIGLOO_CANARY_COMMENTS_URL`，寫在 `tests/integration/.env.local`（git 已忽略）。檔案 key、名稱與連結都不進 repo，canary 也不印出它們。
- 沒設定、或檔案中沒有留言時，印出「skipped」並說明原因，不算失敗。
- 留言會隨真實工作變動，所以不斷言固定的數量，只斷言不變的性質：
  - `list_comments` 成功、`unreadable` 為 0、`scope: "file"` 的討論串數不少於 `scope: "page"` 的。
  - `scope: "file"` 時，回傳的未讀討論串數不超過工具列「Comment (N unread)」的 N（面板沒讀完時這項略過）。M4（2026-12-10）發現 N 也算未讀的回覆，所以兩者不相等，原本「等於 N」的預期已改。
  - 呼叫前後工具列的 N 不變，代表沒有討論串被標為已讀。
  - 結束後側邊欄回到原本的分頁、工具回到 Move、畫面沒有移動。
  - 0.9.0 起，`inspect_nodes` 結束後分頁回到原本的分頁（決定 4）：canary 先切到 Comments 分頁再呼叫 `inspect_nodes`，結束後應仍在 Comments。
- 截圖修正（0.8.2 起）：畫面上有標記時，確認 `clustered-pins` 存在、shadow root 中有至少一個 `figma-pinnable-comment-pin`，代表修正依賴的結構還在；截圖後確認沒有殘留隱藏樣式。截圖中是否真的沒有標記，canary 不以像素判斷，由發版前的人工檢查負責。畫面附近沒有標記時印出「skipped」。
- 只印出計數、布林值與錯誤碼。斷言失敗的訊息也只含計數，不含作者、內文、page 名稱。

### 訪客 canary（每日 CI）

只確認 `list_comments` 回報 `UI_NOT_READY` 與登入的提示，不讀任何留言。M0 若發現訪客其實看得到留言，改為只確認不報錯，並重新討論隱私影響。

## 使用者要做的事

不需要建立測試檔。需要：

- M0：在既有檔案中挑一個有留言、也有帶標記的 frame 的檔案，在瀏覽器前景開啟；執行結構傾印並先看過輸出；修正前截一次圖、自己看有沒有標記。約 15 分鐘。
- M1：用修正後的版本再截一次、自己看。約 5 分鐘。
- canary：確認 canary 帳號看得到一個有留言的檔案，必要時設定 `FIGLOO_CANARY_COMMENTS_URL`，並在發版前執行登入版 canary。
- M4：在同一個檔案上看 `list_comments` 的結果是否和面板一致（結果只在使用者自己的對話中，不進 repo 與回報）。

## 里程碑

每個里程碑完成後先不 commit，回報結果，等使用者同意後再 commit。不 push、不發 PR，直到使用者另外指示。

### M0：在既有檔案上確認（唯讀，只記結構）

- 寫結構傾印 `tests/canary/comments-structure.js` 與它的單元測試（哨兵字串不出現在輸出中）。
- 使用者在既有檔案上執行，確認並寫進相容性紀錄：
  - 0.8.1 的截圖是否拍進標記（見上）。
  - `clustered-pins` 與舊容器的結構、標記的數量。
  - 切回原本的分頁時，工具是否自動回到 Move；切到 Comments 時選取是否被清掉（只看結果，不記選取的是什麼）。
  - 面板的列結構、是否有項目清單、有沒有可捲動的空間。
  - 檔案中有沒有已解決的討論串出現在面板預設清單中（只記數量）。
  - 訪客開啟時有沒有 Comments 分頁（使用者以未登入的視窗開啟一個可公開檢視的檔案；只記有或沒有）。
- 每一項標明「確認」或「未能確認」，未能確認的照「在既有檔案上確認不了的事」處理。

驗證：結構傾印的單元測試通過；相容性紀錄中沒有任何留言內文、姓名、page 或檔案名稱（commit 前以 `grep` 檢查傾印輸出中只有 `<text:N>` 這類佔位）。

### M1：截圖不拍進新的留言標記，發 0.8.2

內容、驗證與發版見上方「截圖中的留言標記」。

### M2：extension 的 `list_comments` 與分頁還原

- 協定：新操作、參數與結果 schema、`PROTOCOL_VERSION` 0.5.0。
- `comments-ops.ts`、`showSidebarTab`、`showPropertiesTab` 切回原本的分頁、`UI_ANCHORS`、`content.ts` 與 `background/operations.ts` 的分派。
- 手寫的 fixture 與詞彙表檢查。

驗證（單元測試，happy-dom 載入手寫的 fixture）：

- 解析：編號、page、作者、相對時間、全文（含項目清單，取無障礙文字而非截斷文字）、回覆數（0、1 reply、N replies）、未讀與已讀。
- `scope: "page"` 過濾掉其他 page；`limit` 截斷並標 `truncated`；`authors: false` 不含姓名。
- 認不得的列計入 `unreadable`；全部認不得時回 `UI_NOT_READY`；空面板回傳 0 並寫明。
- 找不到 Comments 分頁時，訪客與非訪客的訊息不同。
- 還原：結束與 Stop 之後都切回原本的分頁與工具；原本就在 Comments 分頁時不切換也不切回。
- `showPropertiesTab`：讀屬性面板的操作結束與 Stop 之後都切回原本的分頁；多步驟的操作只切換一次。現有的 dom-fixture 測試照常通過。
- 虛擬化：以假的捲動容器模擬分批渲染，確認去重、捲到底停止、還有沒渲染的列或預算用完時 `complete: false`。
- 協定測試：舊版 extension 遇到新版 server 時回報 `PROTOCOL_MISMATCH`。

### M3：MCP 的 `list_comments`

- `comment-tools.ts`：參數驗證、文字輸出、大小截斷、`authors: false` 的代號、log 只有計數。
- 重新產生 `docs/mcp-tools.md` 與 `tests/skill-eval/evals/mocks/figloo/_tools.json`（`tool-docs.test.ts` 會檢查）。

驗證：

- 以 `startBridge` 與 `openFakeExtension` 跑完整鏈路：正常、空面板、部分認不得、`complete: false`、`UI_NOT_READY`、`USER_INTERRUPTED`。
- 輸出大小：200 則長留言時不超過 `maxOutputBytes`，並寫明被截斷。
- log 測試：輸出中不含 fixture 的作者與內文字串。
- 確認沒有任何檔案寫到 `~/.figloo/`。

### M4：真實 Figma、canary、skill、文件，發 0.9.0

- 在既有檔案上實測：`scope: "page"` 與 `"file"` 的數量、耗時與 UI 操作數、結束後的分頁、工具、畫面與選取、工具列的未讀數不變。使用者在自己的對話中比對結果與面板是否一致；寫進相容性紀錄的只有數量、耗時與「一致／不一致」。
- 登入版 canary 加上「canary」一節的檢查。
- 訪客 canary 加上 `UI_NOT_READY` 的檢查。
- figloo-implement skill 新增一小節：留言是設計師與 PM 的回饋，和畫布上的文字註解不同；可能已過時、可能已在設計中處理；引用時標明是留言與編號；要不要依留言修改實作，先問使用者；不把留言內容寫進程式碼註解或 commit。skill 的 description 加上 `list_comments`。
- Skill 評估：在 `tests/skill-eval/` 加一個案例：使用者要求「看看設計師留了什麼回饋再實作」時，agent 呼叫 `list_comments`，並在依留言改動前先詢問使用者。mock 的留言用假資料。
- 文件：見下一節。
- 發版前：單元測試與 typecheck、`pnpm package`、`pnpm test:release`、登入版 canary（提醒使用者執行）。

## 文件與版本

0.8.2：

| 文件 | 改動 |
|---|---|
| CHANGELOG.md | 0.8.2：截圖不再拍進新版的留言標記 |
| ROADMAP.md | 目前版本 0.8.2 |
| `docs/compatibility/` | 留言標記的新結構、修正前後的結果 |
| 版本 | `docs/development.md:28-32` 的五處：manifest、三個 `package.json`、plugin.json（版本與 bundle URL） |

0.9.0：

| 文件 | 改動 |
|---|---|
| `docs/mcp-tools.md`、`_tools.json` | 由 server 重新產生 |
| README 與 README.zh-TW 的工具表 | 加上 `list_comments` |
| README 與 README.zh-TW 的「Privacy and security」 | 留言是他人寫的內容與姓名，會交給 agent 與其模型供應商；可以 `authors: false`；Figloo 不存檔 |
| SECURITY.md | 「The extension」一節中「Figloo never edits the design」那段加上「切換側邊欄分頁與工具，並切回」；「Where design content goes」加上留言；「Data on your machine」註明留言不存檔、log 不含留言 |
| `docs/compatibility/` | 新的相容性紀錄（M0、M2 到 M4 的發現與「沒有驗證」），README 的相容性表加上留言面板（英文 UI、登入、檢視權限） |
| 疑難排解（中英） | `list_comments` 的 `UI_NOT_READY` 情境：訪客、非英文 UI |
| CHANGELOG.md | 0.9.0：新增 `list_comments`；讀屬性面板的工具結束後切回原本的側邊欄分頁；協定升到 0.5.0，extension 與 server 須一起更新 |
| ROADMAP.md | 0.9.0 一節；v1 之後的候選：留言對應 frame、已解決的討論串、其他 UI 語言 |
| 版本 | 同上五處 |

可以另外處理、不在這個計畫中修的既有問題：

- SECURITY.md 與 README 的資料表沒有列出 `~/.figloo/surveys/`。
- CHANGELOG.md 最底下的 `[Unreleased]` 比較連結仍是 `v0.4.1...HEAD`。

## 隱私的決定

- 預設只讀目前 page、未解決的討論串，讀取量最小。
- 作者姓名預設回傳，`authors: false` 時不回傳（決定 1）。
- 不存檔、不快取；MCP 與 extension 都不把留言寫到磁碟。
- log、Diagnostics、錯誤訊息與 canary 輸出都不含作者、內文與 page 名稱，只有計數與錯誤碼。
- 時間只回傳畫面上的相對時間，不推算絕對時間。
- 不讀回覆內容，減少他人文字的外流。
- 工具說明、README 與 SECURITY.md 都寫明：留言含他人的姓名與文字，會交給 agent 與其模型供應商。
- 在既有檔案上的確認只記結構（見「沒有測試檔時的做法」）；fixture 是手寫的假資料，有自動檢查。

## 風險

| 風險 | 緩解 |
|---|---|
| Figma 改介面：雜湊 class、英文的 `aria-label` | 以 `data-card-main-action` 與 ARIA 結構為主；錨點標為 fragile；認不得就大聲失敗；登入版 canary 檢查 |
| 手寫 fixture 與真實結構有落差，單元測試過了、真實 Figma 讀不到 | fixture 照抄結構傾印；登入版 canary 與 M4 實測是最後的把關；Figma 改版時重跑結構傾印 |
| 虛擬化、已解決的討論串、需要捲動時是否標為已讀，在真實 Figma 上都沒有驗證 | 讀不完就 `complete: false`；已解決的無法確認就 `resolvedIncluded: "unknown"`；canary 比對工具列的未讀數；寫進相容性紀錄的「沒有驗證」 |
| canary 依賴會變動的真實留言 | 只斷言不變的性質，不斷言數量；沒有留言時 skipped |
| 在真實檔案上確認時洩漏他人的姓名或留言 | 結構傾印是白名單且有哨兵測試；回報只寫有／沒有與數量；截圖不進 repo |
| 只支援英文 UI | 認不得時回 `UI_NOT_READY` 並說明；其他語言列入 ROADMAP |
| 切到 Comment 模式後沒切回，使用者點畫布變成新增留言 | 在 `finally` 中還原，Stop 之後也執行；還原失敗時在結果中提醒使用者 |
| `showPropertiesTab` 切回原本分頁改變了現有工具的行為 | 只在操作結束時切回一次；CHANGELOG 寫明；現有測試與 canary 檢查 |
| 他人的姓名與文字送到模型供應商 | 見「隱私的決定」 |
| 相對時間不精確 | 原樣回傳，工具說明寫明 |
| 協定升版後 extension 與 server 必須一起更新 | 只在 0.9.0；`PROTOCOL_MISMATCH` 說明要更新哪一邊；CHANGELOG 註明 |
| shadow DOM 標記的隱藏在 happy-dom 中測不準 | 真實 Figma 人工檢查；canary 檢查結構 |
| 編輯權限下的面板與行為不同 | 沒有驗證，寫進相容性紀錄的「沒有驗證」；Figloo 本來就以檢視權限為主 |

## 規模估計

| 部分 | 估計 |
|---|---|
| M0：結構傾印與它的測試 | 約 80 行，加測試約 50 行 |
| M1：截圖修正與 0.8.2 | 約 5 行，加測試約 40 行，加版本與文件 |
| extension：`comments-ops.ts`、分頁切換的一般化與還原、錨點、分派 | 約 300 到 400 行，加測試約 350 行 |
| 手寫 fixture 與詞彙表檢查 | fixture 約 150 行，檢查約 40 行 |
| 協定 | 約 40 行 |
| MCP：`comment-tools.ts` | 約 150 行，加測試約 200 行 |
| canary、skill、評估、文件 | 約 12 個檔案 |
| 使用者的時間 | M0 約 15 分鐘，M1 約 5 分鐘，M4 的比對與 canary 約 15 分鐘；不需要準備測試檔 |
| 工作量 | M0 與 M1（0.8.2）約 1 個工作階段；M2 到 M4（0.9.0）約 2 到 3 個工作階段 |

## 剩下的問題

1. canary 帳號目前看得到的檔案中，有沒有已經有留言的？沒有的話，要把哪個既有檔案分享給 canary 帳號（只需要檢視權限），或者接受登入版 canary 的留言檢查一直是 skipped。
