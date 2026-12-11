# Dowsing v0.6.2-preview

Dowsing 在 Windows 收集系統與診斷資料，輸出供 Precog 開啟的 ZIP。此版本仍在持續完善，並非舊版所有收集選項的完整替代品。

## 執行

建議從 [GitHub Actions](https://github.com/ToroSU/Precog/actions/workflows/dowsing-preview-build.yml) 下載 main 最近一次成功建置的 `Dowsing-preview-Windows` artifact，解壓縮後執行 EXE。也可在安裝 Python 3.10 以上與 Tkinter 的 Windows 上執行 `python Dowsing.py`。程式會要求管理員權限。

- **Default**：系統、裝置、驅動、應用程式與電源摘要。
- **Debug (Full Collection)**：包含 Default，並增加 Event Log、WER、可靠性紀錄、Dump、OEM INF 與其他診斷資料。

輸出檔案位於程式執行時的工作目錄，名稱為 `Logs_<Windows帳號>_<YYMMDD_HHMM>.zip`。同名時會加上編號，避免覆寫。

收集期間可取消：程式會中止工作並清除本次輸出。成功時只保留驗證過的 ZIP；壓縮失敗時保留收集資料。複製與清除操作不會修改原始 Log 或 Dump。

## 收集狀態

ZIP 包含 `_CollectionStatus.txt`、`_RunLog.txt` 與 `_CollectionManifest.json`。JSON 記錄模式、版本、項目結果和壓縮前的檔案清單，供 Precog 的 Collection Status 使用。清單不包含自己，且檔案存在不代表內容完整。Installed Updates 若查詢失敗，會保留錯誤資訊與可能不完整的 CSV。

## 診斷資料與限制

Debug 的來源、時間範圍、筆數上限和 Dump 路徑見 [DOWSING-EVIDENCE.md](DOWSING-EVIDENCE.md)。WER 或 Dump 可能不存在、位於自訂位置，或因權限與其他原因無法收集；請查看 ZIP 中的收集狀態，不要把空結果直接當成沒有問題。

Dump 檔案可能很大，會增加複製、壓縮時間與儲存空間。Log 和 Dump 可能包含敏感資料，分享前請先檢查。

## 測試

```powershell
python -m unittest -v test_dowsing.py
```

GitHub Actions 會在 Windows 執行測試並建置 EXE。部分真實 Windows 查詢整合測試由 CI 環境啟用。
