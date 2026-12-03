# 票据识别工作台

批量识别发票图片、PDF 和压缩包，对照原票核对后导出 Excel 台账。支持本地离线 OCR 和云端识别，适用于 Windows 和 Apple 芯片 Mac。

**源码公开，个人使用永久免费。**

[功能截图](#功能截图) · [快速开始](#快速开始) · [数据保存位置](#数据位置与边界) · [开发与构建](#开发与构建)

## 功能

### 批量识别与发票台账

拖入图片、PDF、ZIP 或 RAR，批量提取发票号码、日期、购销方和金额。台账支持搜索、筛选和按金额排序，列表左侧显示二次核对状态。

![工作台的批量导入入口、发票台账和二次核对状态](docs/screenshots/batch-ledger.png)

### 对照原票逐张校对

左侧查看原票，右侧编辑字段和商品明细。点击右侧字段可定位票面区域，确认后自动进入下一张。

![逐张校对窗口，左侧是原票预览，右侧是可编辑的识别结果](docs/screenshots/invoice-review.png)

### 按需导出 Excel

导出全部或勾选的记录，并选择需要的列。Excel 包含「发票台账」和「商品明细」两个工作表，发票号码与税号保留为文本。也支持 CSV、JSON 和复制到剪贴板。

![导出选项窗口，可选择列字段和 Excel、CSV、JSON 等导出方式](docs/screenshots/export-options.png)

## 快速开始


| 平台                                  | 启动方式                                                                                                                                |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Windows 10/11（64 位）                | 完整解压便携包，双击`SmartInvoiceWorkbench.exe`。换电脑时复制整个 `SmartInvoiceWorkbench` 文件夹，保留同级的 `_internal` 和 `runtime`。 |
| Apple 芯片 Mac（macOS 13 或更新版本） | 解压并打开`.app`。包内含 ARM64 运行库、RapidOCR 和模型。已完成包结构与依赖校验，原生 Mac 启动仍待验证。软件包目前未签名和公证。         |
| Windows 从源码运行                    | 按「开发与构建」准备环境后，双击项目根目录的`启动工作台.cmd`。                                                                          |

Windows 便携包内置 Python 运行库、前端、UmiOCR 2.1.5、中文模型和 UnRAR 7.23。桌面窗口使用 Microsoft Edge WebView2，缺少 WebView2 时会用默认浏览器打开。硬件配置和 Mac 启动步骤见 [电脑配置与 Mac 使用说明](电脑配置与Mac说明.md)。

首次默认进入本地离线模式。在「设置 → 本地识别」可以检查连接。随包 UmiOCR 会按需在后台启动，工作台通过 `127.0.0.1:1224` 与引擎通信。离线模式全程在本机处理，模型已随包提供。自行指定的 UmiOCR 需启用 HTTP 服务。退出工作台后，UmiOCR 可能留在系统托盘供再次使用。

使用云端识别时，在「设置 → 云端服务」填写自建服务地址或 TextIn 凭据，保存后切换到「云端模式」。详见 [云端识别部署与配置](#云端识别部署与配置)。

<details>
<summary>Windows 离线识别与迁移说明</summary>

本地识别设置的 UmiOCR 路径可以留空。旧路径失效时，软件会自动查找随包引擎。软件先保存配置再检查引擎，检查最多约 40 秒，期间可以关闭设置窗口。引擎退出、端口占用或文件缺失时，日志位于数据目录中的 `workbench.log` 和 `umi-startup.log`。

便携包分别加载工作台和 UmiOCR 的运行库。发布时重新生成引擎配置。随数据目录迁移到另一台电脑后，旧电脑加密的云端密钥需重新填写。

</details>

## 工作流程

1. 选择本地或云端模式。云端模式先配置服务。
2. 导入图片、PDF、ZIP 或 RAR，也可批量选择、拖放或粘贴截图。
3. 压缩包在本机递归展开；PDF 和多帧 TIFF 逐页生成记录。遇到坏文件、加密文件或识别失败时保留错误记录，其余文件继续处理。
4. 点击任意发票记录进入明细核对，勾选行首复选框可批量导出。详情支持拖动分栏和 `Ctrl` 或 `⌘` 滚轮缩放，点击右侧字段会定位左侧票面。点「开始逐个校对」可按当前列表顺序核对，每次确认后保存当前记录并打开下一张。
   - 字段漏提取时，展开「查看识别原文」，选中文字后点「复制选中」，也可点「复制全部」。回到右侧字段，用 `Ctrl+V` 或 `⌘V` 粘贴后保存。备注为空时可从「从识别原文补录」直接打开原文。若原文也缺少对应内容，可对照左侧票面手动填写。
5. 导出全部或勾选记录。Excel `.xlsx` 包含“发票台账”和“商品明细”，也支持 CSV、JSON 和复制到剪贴板。

批次可停止；正在执行的单页请求结束后停止，完成结果保留。关闭程序导致的未完成批次会在下次启动时标记中断，重新导入未完成文件即可。重复导入会生成独立记录，请按发票号码核对，软件不擅自合并或删除票据。

## 云端识别部署与配置

工作台继续运行在使用者电脑上，负责解包、分页、提取发票字段和保存台账。云端模式将每页票面图发给已配置的 OCR 服务。可自建 Umi-OCR 服务，也可直接接入 TextIn xParse。

### 自建 Umi-OCR（Linux 云服务器 + Docker）

1. 准备安装了 Docker 的 x86_64 Linux 服务器。上游 Paddle 镜像需要 CPU 支持 AVX，可先用 `lscpu | grep -w avx` 检查。在服务器上执行以下命令构建并启动无界面服务。示例将 OCR 端口映射到宿主机回环地址，由下一步的 HTTPS 代理访问。

   ```bash
   mkdir -p umi-ocr-docker
   cd umi-ocr-docker
   curl -fsSLO https://raw.githubusercontent.com/hiroi-sora/Umi-OCR_runtime_linux/main/Dockerfile
   docker build -t umi-ocr-paddle .
   docker run -d --name umi-ocr --restart unless-stopped \
     -e HEADLESS=true -p 127.0.0.1:1224:1224 umi-ocr-paddle
   curl -fsS http://127.0.0.1:1224/api/ocr/get_options
   ```

   最后一条命令应返回 OCR 选项的 JSON。启动失败时，可用 `docker logs umi-ocr` 查看日志。上游构建步骤及兼容性说明见 [Umi-OCR 官方 Docker 文档](https://github.com/hiroi-sora/Umi-OCR_runtime_linux/blob/main/README-docker.md)。
2. 将 OCR 域名解析到云服务器，为域名配置有效的 TLS 证书。下面以同一台服务器上的 Nginx 为例，使用 HTTPS 和 Bearer Token，仅代理工作台识别与检查所需的两个地址。替换域名、证书路径和 `REPLACE_WITH_YOUR_TOKEN`。可用 `openssl rand -hex 32` 生成随机 Token。

   ```nginx
   server {
       listen 443 ssl;
       server_name ocr.example.com;
       ssl_certificate /path/to/fullchain.pem;
       ssl_certificate_key /path/to/privkey.pem;

       location ~ ^/api/ocr(/get_options)?$ {
           if ($http_authorization != "Bearer REPLACE_WITH_YOUR_TOKEN") { return 401; }
           client_max_body_size 64m;
           proxy_read_timeout 180s;
           proxy_set_header Authorization "";
           proxy_pass http://127.0.0.1:1224;
       }

       location / { return 404; }
   }
   ```

   用 `sudo nginx -t` 检查并重载配置。在云服务器安全组和系统防火墙中允许工作台访问 `443/tcp`，保持 `1224/tcp` 仅在服务器本机可访问。检查 HTTPS 地址 `/api/ocr/get_options` 时，未携带 Token 应返回 `401`，携带正确的 `Authorization: Bearer <Token>` 应返回选项 JSON。配置指令见 [Nginx 代理模块文档](https://nginx.org/en/docs/http/ngx_http_proxy_module.html)。
3. 打开工作台「设置 → 云端服务 → 自有云端服务器」。填写 `https://ocr.example.com`，在 Bearer Token 栏填写 Token 本身，点击「保存并检查云端配置」。连接成功后切到「云端模式」，用一张测试图片确认能完成识别。

   工作台使用 `GET /api/ocr/get_options` 检查连接，使用 `POST /api/ocr` 提交 Base64 图片。已有路径前缀的代理也可填写完整识别地址，如 `https://ocr.example.com/gateway/api/ocr`，同时需代理同一前缀下的 `/gateway/api/ocr/get_options`。接口格式见 [Umi-OCR 官方 HTTP 手册](https://github.com/hiroi-sora/Umi-OCR/blob/main/docs/http/README.md)和[图片 OCR 文档](https://github.com/hiroi-sora/Umi-OCR/blob/main/docs/http/api_ocr.md)。

本地识别可从 [Umi-OCR 开源仓库](https://github.com/hiroi-sora/Umi-OCR)查看源码，在 [Umi-OCR 发行页](https://github.com/hiroi-sora/Umi-OCR/releases)下载外部引擎。自行启动外部引擎时请确认全局设置中的 HTTP 服务已启用，默认地址为 `http://127.0.0.1:1224`。

### 接入 TextIn xParse 托管服务

1. 登录 [TextIn 官网](https://www.textin.com/)，在工作台的开发者信息中获取 `x-ti-app-id` 和 `x-ti-secret-code`，并确认账号具有 xParse 权限和可用额度。
2. 打开「设置 → 云端服务 → TextIn API」，填写 App ID 和 Secret Code，API 地址使用默认的 `https://api.textin.com/api/v1/xparse/parse/sync`。
3. 点击「保存并检查云端配置」，切换到云端模式后用一张测试图片验证。配置检查仅检查本机配置，真实请求才会校验凭据和额度，并按账号规则计费。

工作台以 multipart 上传 `file` 和 JSON `config`，读取 `data.elements` 的文本、位置和表格结构。接口及响应说明见 [TextIn 官方同步解析文档](https://docs.textin.com/api-reference/endpoint/xparse/v1/parse-sync)和[返回结构文档](https://docs.textin.com/xparse/v1/parse-response)。

## 数据位置与边界

Windows 便携版默认把数据保存在 `SmartInvoiceWorkbench.exe` 同级的 `data/` 文件夹，首次启动时创建。Windows 源码运行时使用项目根目录的 `data/`。Mac 版使用 `~/Library/Application Support/SmartInvoiceWorkbench/`。

点击首页底部的「本地数据位置」，或进入「设置 → 电脑配置」，即可查看实际路径、打开文件夹或复制路径。

- `workbench.sqlite3`：台账与批次信息。
- `images/`：每页预览图，支持重新识别。
- `settings.json`：服务配置，Secret Code / Token 使用 Windows DPAPI 或 macOS 钥匙串，不返回前端明文。
- `workbench.log`：启动与运行日志。

台账不依赖浏览器缓存。删除记录也会删除其预览图；清空前请按需导出。发票原文和预览图在本机以普通文件保存。可通过环境变量 `INVOICE_DATA_DIR` 为测试或独立数据集指定目录；不要将不同 Windows 用户的加密配置混用。

Windows 版升级时，退出旧版后可把已有的 `data/` 复制到新版 EXE 同级。如果从使用 `%LOCALAPPDATA%/SmartInvoiceWorkbench/` 的旧版升级，可把旧数据目录复制到新版 EXE 同级并命名为 `data`。新版便携包首次解压没有台账，发布时请使用全新的打包目录。

文件限制：单文件 100MB、单批次上传 200MB、解包累计 500MB、1000 个压缩条目、4 层压缩嵌套、500 页。加密 PDF/压缩包先自行解密。支持 PNG/JPG/JPEG/WEBP/BMP/TIF/TIFF/PDF/ZIP/RAR，不支持 OFD、HEIC、分卷和加密 RAR。每页按一张票据处理；一页多票请先裁分后导入。

本地规则使用全半角归一化、发票号码/日期/金额、公司名称/税号提取、相对位置分区及商品表格解析。规则无法保证覆盖所有票种；OCR 字符置信度不是字段准确率，未知字段留空并提示核对，不填入虚构信息。

## 开发与构建

源码提交范围、机密保护和提交检查见 [仓库提交说明](REPOSITORY.md)。

首次安装开发环境需要 Python 3.12、Node 22 和网络。

```powershell
powershell -ExecutionPolicy Bypass -File scripts/setup.ps1
```

离线识别还需要完整的 UmiOCR 运行库。可将其放入 `runtime/Umi-OCR/`，或在工作台设置中填写 `Umi-OCR.exe` 的路径。要导入 RAR，先运行 `.venv/Scripts/python.exe scripts/prepare_assets.py` 准备 UnRAR。

前后端分开开发时，先启动本机服务，再在另一个终端启动 Vite。

```powershell
$env:INVOICE_DEV='1'
.venv/Scripts/python.exe launcher.py --server
# 另一个终端：
cd frontend
npm run dev
```

运行自动测试和 Windows 打包命令。

```powershell
.venv/Scripts/python.exe -m pytest -q
powershell -ExecutionPolicy Bypass -File scripts/build.ps1
```

`build.ps1 -UmiPath '其他稳定版目录'` 可指定随软件携带的完整 UmiOCR 目录。打包使用 PyInstaller，前端生产资源直接由本机 FastAPI 提供，不调用开发服务器。浏览器模式可用 `launcher.py --browser`；本机服务默认端口 17863，可用 `--port` 更改。

## 验证情况

Windows 便携包有独立回归测试。测试将 EXE 和依赖复制到中文路径，使用独立的数据目录和 OCR 端口，验证引擎冷启动、真实 PDF 识别、Excel 导出、配置和台账持久化。准备便携包和样本后，可运行 `.venv/Scripts/python.exe scripts/smoke_portable_clean.py`。

自动测试覆盖 ZIP/RAR、嵌套压缩包、多页和加密 PDF、多帧 TIFF、取消、重识别失败后的数据保留、凭据存储和 Excel 导出。其中远程 UmiOCR 和 TextIn 使用模拟响应验证请求与解析。ZIP/RAR/PDF/图片也已通过 Windows 便携包批量识别验收。

## 目录

- `backend/` 本机服务、文件处理、识别与导出
- `frontend/` 工作台界面
- `launcher.py` 桌面启动器
- `tests/` 自动测试
- `scripts/` 安装、构建和离线验证
- `docs/screenshots/` README 功能截图

## 使用授权

工作台自有部分如需商用，须事先取得像素无限工作室授权。第三方组件适用各自的许可。TextIn 额度和自建服务器费用按对应服务方规则结算。

## 开源鸣谢

Windows 本地识别通过 [Umi-OCR](https://github.com/hiroi-sora/Umi-OCR) 调用 [PaddleOCR-json](https://github.com/hiroi-sora/PaddleOCR-json)。感谢 Umi-OCR、飞桨 OCR 生态与 [PaddleX](https://github.com/PaddlePaddle/PaddleX) 项目的开源贡献。Umi-OCR 采用 [MIT 许可](licenses/Umi-OCR-LICENSE.txt)，随包依赖见 [第三方组件声明](THIRD_PARTY_NOTICES.md)。

工作台也参考了 FineHow 早期的开源项目。[invoice_ocr](https://github.com/FineHow/invoice_ocr)

## 像素无限工作室

我们是像素无限工作室，制作实用软件和创意内容，也提供企业工作流定制开发与培训服务。

如果你喜欢这个软件，想了解我们的新作品，或有改进建议，欢迎通过下方方式找到我们。

- 使用反馈与优化建议可以在微信公众号 **像素无限Pixel Infinity** 留言。
- 软件定制、项目合作与其他咨询可通过官网公布的联系方式联系。[像素无限工作室官网](https://xiangsuwuxian.gulu9832.xyz/)
