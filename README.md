# MikuMikuFrame

MikuMikuFrame 是一款在 PC 上外接相机使用的 AR 软件。将相机接入电脑后，即可在实时画面中摆放虚拟角色、调整场景与光照，并拍摄带 AR 角色的照片。普通 PC 加一台外接相机即可使用，无需专用摄影棚设备；如有第二块屏幕，还可开启副屏同步预览和回放。照片和模型保存在本机。

## ✨ 功能简介

- **相机预览**：使用系统摄像头、USB 相机、采集卡或 iPhone 连续互通相机，可切换输入设备和预览清晰度。
- **角色与动作**：内置角色，支持导入 VRM / PMX / GLB 模型；提供站姿、表情、待机动画和 PMX 头发物理。
- **定位与构图**：支持定位标记跟随或手动布景，调整角色大小、位置和旋转，并可锁定构图。
- **场景与光照**：自动匹配画面光照，也可手动调整灯光；支持镜头视角、曝光和白平衡设置。
- **拍摄与副屏**：支持即时、3 秒或 5 秒倒计时拍摄；可选副屏同步预览和回放，支持重拍。
- **历史与导出**：浏览拍摄记录，下载合成图或原图，导出 GLB / glTF / ZIP 工程。
- **场景编辑**：三维视角下调整角色、灯光和相机，支持移动、旋转、缩放、行走浏览和撤销重做。
- **关于与日志**：查看版本号、素材授权和运行日志位置。

## 📦 下载与安装

- 在 [GitHub Releases](https://github.com/RJiazhen/miku-miku-frame/releases) 下载 macOS（Apple Silicon）或 Windows 安装包。
- 首次连接相机时请允许应用访问相机。
- 当前版本号可在应用顶部「关于」中查看。

## 🚀 快速开始

1. 将相机连接到电脑并启动应用。
2. 选择模型、动作和表情，连接相机。
3. 使用定位标记或手动布景调整构图，按需开启副屏。
4. 选择倒计时并拍摄 AR 照片。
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
