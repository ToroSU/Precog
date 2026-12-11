# Precog & Dowsing

Windows 系統狀態收集與檢視工具，適用於 RD、QA 與現場工程師。

- **Dowsing**：在目標機台收集系統、裝置、驅動與診斷資料，輸出 ZIP。
- **Precog**：在瀏覽器中開啟 Dowsing Log，檢視系統快照與診斷紀錄。

除了 Debug，也可以在不同專案階段或 Image 版本保留 Log，之後再回頭檢視當時的系統狀態。

## 快速開始

### 1. 下載並執行 Dowsing

1. 前往 [Build Dowsing preview 的 GitHub Actions](https://github.com/ToroSU/Precog/actions/workflows/dowsing-preview-build.yml)。
2. 選擇 **main** 分支最近一次成功的執行，在 **Artifacts** 下載 `Dowsing-preview-Windows`，解壓縮後執行 `Dowsing-preview.exe`。
3. 允許 Windows 管理員權限，選擇收集模式：
   - **Default**：收集系統、裝置、驅動、應用程式與電源相關資料。
   - **Debug (Full Collection)**：在 Default 的基礎上增加事件紀錄、WER、可靠性資料、Dump 與其他診斷資料。
4. 等待收集及 ZIP 驗證完成。輸出檔名為 `Logs_<Windows帳號>_<YYMMDD_HHMM>.zip`；同名時會加上編號，避免覆寫。

GitHub Actions 的 artifact 有保存期限，下載時可能需要登入 GitHub。Dump 可能較大，Debug 模式的收集與壓縮時間會因機台而異。

### 2. 開啟 Precog

1. 從 repository 的 [main](https://github.com/ToroSU/Precog/tree/main) 選擇 **Code → Download ZIP** 並解壓縮，或使用 Git clone。
2. 開啟 `precog-v2/Precog.html`。請保留同一資料夾內的 `assets`，HTML 需要其中的 CSS 與 JavaScript。
3. 在 Precog 選擇 Dowsing 輸出的 ZIP，或將 ZIP 拖入畫面。
4. 使用 **Machine View** 查看系統快照、裝置與驅動；使用 **Debug → Findings / Evidence** 檢視診斷紀錄。

> 根目錄的 `Precog.html` 是舊版；目前更新中的版本位於 `precog-v2/`。

Precog 的 HTML 會載入外部 Vue、JSZip 與 Tailwind 資源，使用時需要能連線至相關 CDN。Repository 內的 `precog-v2/` 不包含 Precog-Local 與 debugger；僅靠 HTML 可查看已轉換的資料和 Dump 清單，不能直接分析 Dump 內容。

## Precog v2.1.0

本版改善深色模式在裝置、驅動、應用程式與事件清單中的對比，並調整 Banner、側邊欄與互動狀態。System Power 頁面內容與樣式維持原有設計。

在 Machine View 左下角的 **⋯ → Collection Status** 可檢視 Dowsing 的收集模式、版本、項目結果與新版 Log 的檔案清單核對結果。舊版 Log 繼續使用既有文字紀錄；檔案清單僅核對名稱，不代表內容完整。

## 收集與檢視範圍

| 資料 | Dowsing | Precog |
| --- | --- | --- |
| 系統、裝置與驅動 | 收集系統快照與狀態 | Machine View 檢視 |
| Event Log | Debug 收集原始 EVTX，並輸出最近 3 天的事件 JSON | 直接讀取 JSON，查看 Findings 與 Evidence |
| WER | Debug 收集指定位置的報告並輸出 JSON | 查看報告與簽章 |
| 可靠性紀錄 | Debug 收集最近 30 天的紀錄及 Windows 穩定性指數 | 依日期檢視紀錄與可用指數 |
| Dump | Debug 複製常見位置找到的 Dump，記錄來源與收集狀態 | 查看路徑及 ZIP 附檔狀態；Dump 內容分析需要額外的本機工具 |

實際資料取決於來源是否存在、權限及 Windows 提供的內容。事件 JSON 每個來源最多 5,000 筆、約 20 MB；可靠性紀錄最多 5,000 筆、約 20 MB。找不到檔案或沒有紀錄不等於機台沒有發生問題。詳情見 [DOWSING-EVIDENCE.md](DOWSING-EVIDENCE.md)。

## 取消與輸出

收集期間可在 Dowsing 按 **Cancel**。取消會中止目前工作並刪除本次收集的暫存資料；不會刪除機台上的原始 Log 或 Dump。正常完成時，只保留驗證成功的 ZIP；若壓縮失敗，會保留收集資料以便處理。

Log 和 Dump 可能包含電腦名稱、帳號、應用程式資訊或其他敏感資料。分享或交給 AI 前，請先確認內容與分享對象；不要將實際 Log 提交到公開 repository。

## 從原始碼執行

Dowsing 需要 Windows、Python 3.10 以上及 Tkinter：

```powershell
python Dowsing.py
```

執行測試：

```powershell
python -m unittest -v test_dowsing.py
```

其他操作與限制請見 [DOWSING.md](DOWSING.md)。

## 專案結構

```text
Precog/
├─ Dowsing.py              # Dowsing 收集程式
├─ test_dowsing.py         # Dowsing 測試
├─ DOWSING.md              # Dowsing 使用方式
├─ DOWSING-EVIDENCE.md     # Debug 資料範圍
├─ precog-v2/              # Precog v2 HTML、CSS、JavaScript
├─ Precog.html             # 舊版 Precog
└─ .github/workflows/      # Windows EXE 建置流程
```

## 目前狀態

Dowsing **v0.6.2-preview**；Precog **v2.1.0**，以 `Precog-2.0-20261016-r2` 為基礎。兩者仍持續完善；收集結果和規則判讀用於協助調查，需搭配原始資料確認。

作者：Toro。授權條款尚未指定。
