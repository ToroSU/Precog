# Precog v2.2.0-preview / Dowsing v0.7.0-preview

2026-12-18。以 2026-12-17 本機 v2.1.1 / v0.6.3 Preview 原始碼為基礎。未包含 Git 歷史或任何實機 Log。

## 建置及測試

在原始碼根目錄使用 Windows Python 3.14 x64（含 Tk）、PyInstaller 6.21.0 和 Node.js 20 以上。測試輸出請用新資料夾。兩個 Python 範例產生器會模擬 PowerShell 回傳值。

```powershell
python -m unittest -v test_dowsing
python -m pip install pyinstaller==6.21.0
python -m PyInstaller --clean --onefile --windowed --name Dowsing-0.7.0-preview Dowsing.py
$check = Start-Process -FilePath .\dist\Dowsing-0.7.0-preview.exe -ArgumentList '--self-test' -Wait -PassThru
$check.ExitCode
npm install --no-save --no-package-lock jszip@3.10.1
python make_test_zips.py fixtures
node test_precog.cjs fixtures
python make_compare_demo.py Demo
node test_compare.cjs Demo
```

自測回傳 0 為成功。環境變數 DOWSING_EVENT_INTEGRATION 設為 1 可在測試機啟用三個額外的 Windows 事件與可靠性查詢測試。開啟 precog-v2/Precog.html 即可操作。前端不需要安裝 Node.js。

## 主要變更

- Dowsing 兩種模式共用 Parent Device Collection。保留原有欄位，增加 Present、DriverInfPath、DriverVersion、MatchingDeviceId、HardwareId 與 LocationPath。Present 來自獨立的 Get-PnpDevice -PresentOnly 列舉。屬性缺少時留空。Manifest 延用 v1。
- compare.js 獨立讀取兩份 ZIP 的相關清單，不混合事件或 Dump。以 Instance ID、唯一硬體和位置配對。裝置狀態轉換優先於版本，消失群組按 A 的 Parent 路徑合併。Extension INF 與主驅動可同時安裝。
- 自動選擇依機型、名稱、OS Build 和 BIOS 推測。原始資料不完整時避免推斷消失。預期升版依專案寫入 localStorage，不會蓋掉裝置錯誤。
- 網頁資源已附在 assets/vendor，包含 Vue 3.5.48、JSZip 3.10.1、Tailwind Play CDN 3.4.17 與授權說明。

## 驗證範圍

Python 29 通過、3 項未啟用。編譯後 EXE --self-test 回傳 0。8 份舊檔以三模式執行 192 種有序組合，檢查流程、分類及同檔結果。另以合成範例測試實際瀏覽器、預期規則、切換、Excel 工作表 XML 與缺檔。未執行管理員完整收集，未逐筆人工驗證 192 組配對。

Precog v2.2.0-preview / Dowsing v0.7.0-preview
Windows x64 · 2026-12-18

快速試用

1. 完整解壓縮，在 Edge 或 Chrome 開啟 Precog.html。請保留 assets 目錄。
2. 將 Demo 資料夾內兩份 ZIP 一次拖到首頁，或按 Compare 後分別選取 A 和 B。
3. 確認 A 是 Demo-A-Before，B 是 Demo-B-After。如果順序相反，按 ⇄ 交換。
4. Image 模式會列出兩組優先檢查。展開 ISST 查看 Code 10 和版本差異，展開 USB Hub 查看受影響的下游裝置。54 個 Inbox 版本變動收在同一類。
5. 試著展開已綁定驅動中的 Demo Wi-Fi，設為預期更新。可在上方的預期更新清單移除。範例均為合成資料。

實機使用

在 DUT 的可寫入目錄執行 Dowsing-0.7.0-preview.exe，選擇 Default 或 Debug，依提示授予 Windows 管理員權限。完成後保留 Logs_*.zip。測試前後維持相同 Dock、周邊、線材及連接埠，分別收集一次。
不必執行 EXE 就能分析現有 Dowsing ZIP。Compare 的前端依賴已在 assets/vendor，基本分析與比較不需連網。外部網站和選用的本機除錯服務另有需求。

比較模式

Image    適用於 Image 或 Phase 更新，優先列出新增異常、裝置缺少、綁定變更和降版。
Stress   適用於同一機台同一 Image，裝置消失及驅動變動的優先度提高。
Machine  適用於不同機台。無法配對的裝置標為單邊配置或待確認。
自動模式依電腦名稱、型號、Build 和 BIOS 推測。重灌、更名或多台 DUT 使用相同名稱時請手動指定。

查看結果

上方 Machine View 可開啟 A 或 B。展開裝置差異後，可跳至單台裝置。從左側 Compare 返回。
搜尋可找裝置、版本、INF 和狀態。完整 Excel 會包含收合項目、資料限制和預期更新，不限於目前搜尋結果。
展開預期更新，輸入 Project 名稱並按 Enter 切換。規則記錄驅動識別與升版前後版本，儲存在目前瀏覽器。不同電腦、檔案位置或隱私模式不保證共用。規則不會略過新增 YB。
比較使用原始 ZIP 的系統資訊、PnP、驅動與應用程式。補充的事件和 Dump 不參與比對。切換前請另存需要保留的案件。

判讀限制

先檢查資料限制。舊 Log 若缺少 Parent、版本或收集狀態，可比較項目會減少。
未偵測到只表示 B 未列出該裝置。外接配置和裝置識別碼可能已變。下游合併依 A 的拓樸，不推斷根因。
相同 Original INF、Provider 和版本不代表檔案二進位內容相同。相同裝置狀態與驅動版本同時變動也不能證明因果。
本版為未簽署的預覽版，EXE 已通過自測，管理員完整收集仍需 DUT 驗證。若遇公司端點防護攔截，請依 IT 流程確認。
