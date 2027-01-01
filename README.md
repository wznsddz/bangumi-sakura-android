# Bangumi 饭团 — 独立安卓客户端 (Android APK)

原生 **Kotlin + OkHttp + 内置 WebView** 打造的独立 Bangumi 安卓 App，无需依赖电脑开机，手机独立运行：

- **追番看板**：支持「全部 / 动画 / 三次元 / 书籍 / 游戏 / 音乐」和「在看 / 想看 / 看过 / 搁置 / 抛弃」，默认**按星期平铺蓝/绿/灰点格子**（蓝=已看、绿=已更新未看、灰=未放送），轻触格子弹出底部快捷栏（看过 / 看到此话 / 想看 / 抛弃 / 撤销 / 单集讨论），也可一键切换海报卡片。
- **每日新番**：紧凑 `一 二 三 四 五 六 日` 放送表，支持点 `☆` 一键加入「在看」。
- **动态互动**：全站 / 好友 / 我的时间胶囊，支持类型筛选、Bangumi 官方小电视**贴表情**、卡片内展开好友评论回复。
- **写日志 & 评论别人（内置持久化 Cookie 浏览器）**：通过原生 `BangumiWebActivity` 持久化保存登录态，登录一次即可在 App 内直接写长评日志、发时间线吐槽、回复好友并通过 Cloudflare Turnstile 验证。
- **樱花粉浅色 / 夜间深色双主题**：自动同步安卓状态栏与底部导航栏颜色，支持系统返回手势收起弹窗。

---

## 方式一：GitHub Actions 云端自动打包 APK（推荐，本机免装 Android Studio）

本机不需要安装 JDK、Android Studio 或 Node.js，3 步即可拿到可安装的 `.apk`：

1. 在 GitHub 上新建一个仓库（**Private 私有仓库即可**，免费账号自带 GitHub Actions 额度）。
2. 将整个 `bangumi-android` 目录里的所有文件（**务必包含 `.github/workflows/build-apk.yml`**）上传或推送到该仓库的 `main` 分支。
3. 打开仓库顶部的 **Actions** 页面 → 等待 `Build Android APK` 工作流跑完（约 2 分钟）→ 在最下方 **Artifacts** 区域下载 **`BangumiFantuan-APK`**，解压后把 `BangumiFantuan-android.apk` 发到安卓手机直接安装即可。

> 提示：你也可以随时在 Actions 页面手动点 **Run workflow** 重新触发打包。

## 方式二：Android Studio 本地编译

如果你本机安装了 Android Studio：
1. 直接用 Android Studio 打开 `bangumi-android` 目录。
2. 等待 Gradle Sync 完成。
3. 点击菜单 **Build → Build Bundle(s) / APK(s) → Build APK(s)**，生成的 APK 位于 `app/build/outputs/apk/debug/app-debug.apk`。

## 电脑端手机尺寸预览（立刻体验）

在打包 APK 之前，你可以直接双击根目录的 **`preview_mobile.bat`**（或在终端运行 `python preview_mobile.py`），在 Windows 上以 `412 × 860` 手机比例提前试用完整安卓界面与所有真实 Bangumi 接口。
