# 源码提交与机密保护

## 仓库边界

**在 `smart-invoice-workbench` 目录提交和推送。** 此目录是桌面工作台的源码仓库。

| 内容 | 是否提交 | 用途 |
| --- | --- | --- |
| `backend/`、`frontend/src/`、前端入口与构建配置 | 是 | 本机服务、桌面界面 |
| `launcher.py`、`启动工作台.cmd` | 是 | 桌面启动 |
| `scripts/`、`tests/`、`.githooks/`、`.github/` | 是 | 安装、构建、验证与提交检查 |
| `requirements*.txt/json`、`frontend/package-lock.json` | 是 | 固定依赖 |
| 使用文档、README 演示截图、`licenses/`、忽略规则 | 是 | 交付说明与第三方声明 |
| UmiOCR 上游源码及安装包 | 否 | 单独准备的外部组件 |
| `.env*`、私钥、`settings.json`、数据库、日志、真实发票 | 否 | 本机配置与个人数据 |
| `.venv/`、`node_modules/`、`runtime/`、`build-assets/` | 否 | 可重新准备的开发环境与运行库 |
| `frontend/dist/`、`build/`、`release/`、`test-output/` | 否 | 构建与测试产物 |

工作台支持本地 OCR、自有 UmiOCR 原生接口和 TextIn。用户通过设置页录入凭据，Windows 使用 DPAPI，macOS 使用钥匙串。

## 首次提交与推送

在仓库根目录执行以下命令完成首次提交和推送。

```powershell
git status --short
git config core.hooksPath .githooks
.venv/Scripts/python.exe scripts/check_repository.py
git add .
.venv/Scripts/python.exe scripts/check_repository.py --staged
git diff --cached --stat
git commit -m "Initial desktop invoice workbench source"
git remote add origin <你的新产品仓库地址>
git push -u origin main
```

将尖括号内的占位内容替换为 GitHub 仓库地址。如果远程仓库已有提交，先获取并检查已有历史。

克隆到其他电脑后，运行以下命令启用提交钩子。

```powershell
git config core.hooksPath .githooks
```

本地钩子检查实际暂存内容。普通模式检查全部已跟踪文件和未忽略的新文件。检查覆盖源码目录白名单、环境配置、数据文件、二进制文件、常见云密钥 ID、明文凭据、私钥和带签名的对象 URL。报告只显示文件路径和问题类型。GitHub 会在推送及拉取请求时运行同一检查。

提交前查看暂存差异。新增源码目录或文件格式时，审查文件后按需更新忽略规则和 `scripts/check_repository.py` 的白名单。

## 从源码准备运行环境

Windows 使用 Python 3.12 和 Node 22。

```powershell
powershell -ExecutionPolicy Bypass -File scripts/setup.ps1
.venv/Scripts/python.exe scripts/prepare_assets.py
```

`prepare_assets.py` 下载并核验 UnRAR。构建 Windows 便携包时，在 `runtime/Umi-OCR/` 放入完整的 UmiOCR 稳定版，或通过 `-UmiPath` 指定外部目录。

```powershell
.venv/Scripts/python.exe -m pytest -q
powershell -ExecutionPolicy Bypass -File scripts/build.ps1 -UmiPath '完整UmiOCR目录'
```

自动测试只收集 `tests/`。依赖 UnRAR 或真实票据的用例在缺少相应资源时跳过。`smoke_*.py` 的实测需要准备对应运行库、样本或便携包。Mac 构建步骤见 [电脑配置与 Mac 使用说明](电脑配置与Mac说明.md)。

分发软件时单独提供完整的便携包和第三方声明。每次发布的便携包应从相应版本的源码重新构建。
