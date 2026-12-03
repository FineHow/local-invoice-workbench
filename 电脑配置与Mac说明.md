# 电脑配置与 Mac 使用说明

## 选哪种识别模式

本地离线模式用本机 CPU 运行 OCR，速度取决于 CPU、内存、图片分辨率和页数。云端模式把页面发送到用户配置的服务器或 TextIn，本机仍负责解压、PDF 渲染、台账和导出。

以下为本软件的使用建议，不是保证所有文档都能运行的官方最低配置，也不是完成了全部机型基准测试后的性能承诺。

| 项目 | Windows 本地离线 | Mac 本地离线 | 云端模式 |
|---|---|---|---|
| 系统 | Windows 10/11，64 位 | macOS 13 或更新版本，Apple 芯片 | 与对应软件包系统要求相同 |
| CPU | 建议四核或以上的较新 64 位 CPU | M1 或更新 Apple 芯片 | 普通 64 位 CPU 即可，PDF 渲染仍用本机 CPU |
| 内存 | 建议至少 8GB，批量 PDF 推荐 16GB | 建议至少 8GB，批量 PDF 推荐 16GB | 建议至少 4GB，8GB 更流畅 |
| 独立显卡 | 不需要 | 不需要 | 不需要 |
| 磁盘 | 建议预留至少 3GB | 建议预留至少 3GB | 建议预留至少 3GB |
| 网络 | 识别、解压、导出均无需外网 | 识别、解压、导出均无需外网 | 需要能连接用户配置的服务 |
| 本地引擎 | UmiOCR 2.1.5 Paddle | RapidOCR 1.4.4 / ONNX Runtime CPU | 服务器 UmiOCR 原生接口或 TextIn |

大量高清 PDF 和台账预览会占用额外磁盘。4GB 内存的电脑优先选择云端、分批导入。Windows Paddle 引擎对部分老 CPU 的指令集存在兼容性限制；出现引擎初始化失败时，可配置兼容的 UmiOCR Rapid 稳定版，或使用云端。软件没有要求安装 NVIDIA CUDA。

“设置 → 电脑配置”会显示当前系统、CPU 逻辑线程数、内存、可用磁盘及内置 RAR 解码器状态。

## Apple 芯片版

文件：`release/SmartInvoiceWorkbench-macOS-AppleSilicon.zip`。

解压后把 `SmartInvoiceWorkbench.app` 拖入“应用程序”，再打开。该 `.app` 使用 Apple ARM64 的 Python、ONNX Runtime、OpenCV、PyMuPDF、PyObjC/Cocoa 和 UnRAR，并附带本地模型；不是改后缀的 Windows 程序，不需要先安装 Python、Node、WinRAR 或下载模型。不包含 Intel Mac 运行库。

Mac 使用 RapidOCR 是因为当前项目提供的 UmiOCR 2.1.5 包是 Windows 可执行程序。Windows 和 Mac 复用相同界面、文件处理、字段解析和导出代码，OCR 结果可能因引擎不同略有差异。

Mac 数据保存在 `~/Library/Application Support/SmartInvoiceWorkbench/`，Secret Code 和 Token 保存在 macOS 钥匙串，配置文件只保存引用。首次保存时可能出现钥匙串系统授权提示。

该包已完成 ZIP 完整性、依赖闭包、ARM64 Mach-O、模型文件、文件权限和软链接检查；共用 RapidOCR 代码已在 Windows CPU 上使用实际发票验证。**`.app` 的原生启动、钥匙串权限和下载交互仍待 Mac 实机验证。**

当前包未使用 Apple 开发者证书签名和公证，首次打开可能被 macOS 拦截。请按系统提供的提示处理；不要关闭 Gatekeeper 或其他系统安全保护。正式对外分发前，需要在 Mac 上完成实机验收并按分发方式签名、公证。

## RAR 修复

便携包自带 RARLAB UnRAR 7.23，Windows 使用 x64 版本，Mac 使用 ARM64 版本。

RAR5 票据样本已验证 PDF 解压、中文文件名保留、OCR 识别和 Excel 导出。

## 构建来源

Mac 便携包由官方 Darwin 运行库与 Darwin wheels 组装，保留 Unix 可执行权限和软链接。所有依赖及下载 SHA-256 写入包内清单；Windows 环境能组装并做静态校验，但不能替代 Mac 原生验收。

准备 Mac 依赖后运行：

```powershell
.venv/Scripts/python.exe scripts/prepare_assets.py --macos
.venv/Scripts/python.exe scripts/prepare_macos_wheels.py
npm run build --prefix frontend
.venv/Scripts/python.exe scripts/build_macos_portable.py
```

来源：[UmiOCR](https://github.com/hiroi-sora/Umi-OCR)、[RapidOCR](https://github.com/RapidAI/RapidOCR)、[ONNX Runtime](https://onnxruntime.ai/)、[Python build standalone](https://github.com/astral-sh/python-build-standalone)、[RARLAB](https://www.rarlab.com/download.htm)。
