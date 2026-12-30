# MikuMikuFrame 发行检查表

## 本地构建

- 使用锁文件安装依赖。执行 `vp run test` 验证无模型启动、双屏、定位、手势、重拍、历史和模拟外部快门。
- 有本地授权模型时，使用 `vp run test:pmx` 验证兼容的 PMX、姿势、表情、待机与倒计时定格。避免在公共 CI 中上传模型。
- macOS 本机测试包运行 `CSC_IDENTITY_AUTO_DISCOVERY=false vp run package:mac`，使用临时签名。Windows x64 安装包运行 `vp run package:win`。生成的文件位于 release，命令不会自动发布。
- 检查应用归档只包含主进程、构建产物、必要元数据和依赖声明。不得包含个人照片、资源包、API 密钥或测试目录。依赖许可证清单由 Vite 生成。
- 仓库已启用 GitHub Actions。推送 `main` 且 `package.json` 的 `version` 发生变化时，Desktop release 会自动构建 macOS arm64 和 Windows x64 安装包，macOS 运行完整验证、两个平台均成功构建后创建或更新含安装包和 SHA256SUMS 的 `v<版本>` GitHub Release。也可以在 Actions 页面手动运行 Desktop release 重新发布当前版本；推送与 `package.json` 版本一致的 `v` 标签同样会触发发布。普通分支推送和拉取请求不触发打包。

## 正式发行前

- [ ] 确认项目源码的开源许可证，核对第三方授权与通知。代码许可不覆盖用户导入的资源。
- [ ] 确定摄影设备和适配器，核实相机厂商 SDK 条款。在两平台用实际机型验证取景、拍摄、JPEG 回传、原片与合成图对齐。
- [ ] 两平台干净安装并授权真实相机，实际连接采集卡和扩展屏，验证输入切换、布景、手势、成片及重新启动后历史可读。
- [ ] 记录目标机型待机、预览、拍照和停用后的 CPU、GPU 与内存。模拟设备数据不能代表现场硬件。
- [ ] 核实正式签名、公证与发行渠道。仅在仓库所有者同意后公开源码、发布版本与安装包。
