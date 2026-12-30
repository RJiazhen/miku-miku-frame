# 外部快门接口

预览使用系统视频输入或 HDMI 采集卡。厂商适配器目前只提供索尼 Camera Remote SDK 的原生桥接源码，SDK 本身和桥接程序不随应用分发。使用前需要确认具体机型、固件和镜头支持的功能。以下步骤尚未用真实机身验证。

## 索尼 USB 快门与焦距

1. 将[索尼官方 SDK](https://support.d-imaging.sony.co.jp/app/sdk/en/index.html) 的 Mac 或 Win64 原始 ZIP 放到用户下载目录。安装 CMake 3.20+ 和 C++17 工具链（macOS 用 Xcode Command Line Tools，Windows 用 Visual Studio 的 C++ 桌面开发组件）。在项目根目录运行以下命令。

```sh
vp run build:sony
vp run dev
```

构建脚本从下载目录选取文件名排序最后的对应平台 SDK，也可以在命令末尾传入 ZIP 路径。构建产物和运行库保存在 Git 忽略的 `temp/sony-build/bin`。可进入该目录运行 `./mmf-sony --probe`（Windows PowerShell 使用 `.\mmf-sony.exe --probe`），只枚举设备，不触发快门。预期显示 `USB=1 total=1`。macOS 已使用 2.02.00 验证加载，Windows 尚待本机编译验证。

2. 开发模式重启应用后自动发现本地构建。打包应用需设置 `MMF_SONY_SDK` 为可执行文件绝对路径。显式设置的优先级为 `MMF_SONY_SDK`、`MMF_SHUTTER`、开发模式自动发现。只接入一台用于拍摄的索尼机身，启用 USB PC Remote，设置单张 JPEG、传输到电脑。不要使用 RAW+JPEG 或连拍。确保当前预览与照片宽高比和取景一致，必要时用 HDMI 采集卡单独预览。
3. 选择该机身的预览，点击「镜头」→「连接索尼 USB 相机」。有可用的毫米焦距时填写视频模式的有效成像宽度（不含裁切掉的区域）。自动模式按焦距更新透视。没有可用焦距或无法确定有效宽度时直接设置手动水平视角。不同输入不会沿用旧的镜头参数。
4. 开启「索尼快门」后，倒计时结束会触发一次快门并等待原始 JPEG。关闭时仅用视频帧合成。相机断开、传输超时或画幅不一致时不自动补拍。拍摄时保持焦距不变。退出相机或切换输入后需要重新连接。
5. `vp run test:sony` 用独立测试进程模拟回传焦距和 JPEG，检查手动覆盖、快门、拍摄记录及场景导出。模拟测试不加载 Sony SDK。

## 通用外部程序兼容接口

1. 选择能同时输出预览和远程拍照的机型。用相同焦距、画幅和裁切，关闭改变取景范围的数码防抖。建议先用标记图对照预览与原片的四角和中心。
2. 为目标机型提供可信的本地可执行文件。启动应用前将环境变量 `MMF_SHUTTER` 设为其绝对路径。应用只会传入一个参数 `capture`，不会启动 shell 或接受渲染进程提供的命令。
3. 适配器应触发一次快门，最多 30 秒内将一张朝向正确的 JPEG 写到标准输出并以 0 退出。日志仅写标准错误。图片不超过 64 MiB。不要开启 RAW+JPEG 或连拍。
4. 开启相机，打开「外部快门」。程序保存原始 JPEG 到 photos/originals，使用相同构图按原片分辨率重新渲染 AR 照片。只在画幅匹配时合成。导出受设备 WebGL 纹理和画布大小限制。失败时不开启低清替代拍摄。
5. 在 macOS 和 Windows 上分别用选定机型验证预览、拍摄、原片回传与角色位置。模拟测试仅覆盖应用端流程。

仓库附有可选的 [gPhoto2 示例](../adapters/gphoto2.sh)。在装有 gphoto2 且相机支持远程拍摄的 macOS 上，从仓库根目录运行 `MMF_SHUTTER="$PWD/adapters/gphoto2.sh" vp run start`。示例使用系统 PATH 中的 gphoto2，未随安装包提供。请参考 [gPhoto2 命令手册](https://gphoto.sourceforge.io/doc/manual/ref-gphoto2-cli.html)。Windows 可提供相同约定的原生 exe。
