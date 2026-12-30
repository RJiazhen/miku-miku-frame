# MikuMikuFrame

MikuMikuFrame 是一款双屏 AR 摄影亭软件。工作人员在主屏摆放角色、连接相机并拍摄，访客通过第二块屏幕同步看到合影预览。照片和模型保存在本机。

## ✨ 功能简介

- **相机预览**：连接系统摄像头、USB 相机、采集卡或 iPhone 连续互通相机，可切换输入设备和预览清晰度。
- **角色与动作**：内置角色，支持导入 VRM / PMX / GLB 模型；提供站姿、表情、待机动画和 PMX 头发物理。
- **定位与构图**：支持定位标记跟随或手动布景，调整角色大小、位置和旋转，并可锁定构图。
- **场景与光照**：自动匹配画面光照，也可手动调整灯光；支持镜头视角、曝光和白平衡设置。
- **拍摄与双屏**：支持即时、3 秒或 5 秒倒计时拍摄，访客屏同步预览和回放，可重拍。
- **历史与导出**：浏览拍摄记录，下载合成图或原图，导出 GLB / glTF / ZIP 工程。
- **场景编辑**：三维视角下调整角色、灯光和相机，支持移动、旋转、缩放、行走浏览和撤销重做。
- **关于与日志**：查看版本号、素材授权和运行日志位置。

## 📦 下载与安装

- 在 [GitHub Releases](https://github.com/RJiazhen/miku-miku-frame/releases) 下载 macOS（Apple Silicon）或 Windows 安装包。
- 首次连接相机时请允许应用访问相机。
- 当前版本号可在应用顶部「关于」中查看。

## 🚀 快速开始

1. 启动应用，选择模型、动作和表情。
2. 连接相机，按需开启访客屏。
3. 使用定位标记或手动布景调整构图。
4. 选择倒计时并拍摄合影。
5. 在「拍摄历史」中查看或导出照片。

## 📁 文件位置

- 照片与模型：`photos` 目录（macOS：`~/Library/Application Support/MikuMikuFrame/photos`，Windows：`%APPDATA%\MikuMikuFrame\photos`）。
- 运行日志：可在应用「关于」页查看实际路径。

## 🧑‍💻 开发

- 本地开发：`pnpm install`、`pnpm run dev`、`pnpm run test`。
- 版本发布：更新 `package.json` 中的 `version` 并推送到 `main` 后，GitHub Actions 会自动构建并发布带安装包的 GitHub Release。
- 更多文档：[架构说明](docs/architecture.md) · [外部快门](docs/shutter.md) · [发行说明](docs/release.md)

## 📄 许可证

- 项目源代码采用 [MIT License](LICENSE)。
- 内置角色模型 `apps/desktop/darkness.vrm` 与站姿动作 `apps/desktop/standing/*.vmd` 适用各自的原始许可，详情见应用内「关于 → 素材与授权」。
- Sony Camera Remote SDK 不包含在本仓库中，构建和使用时需遵守 Sony 的许可条款。
