# Grid 重叠修复：Steam 实机验收

## 复现与原因

通过既有 SSH 连接和 Steam QuickAccess 的本机 CEF 调试入口采集 DOM 与真实截图（`Page.captureScreenshot` 使用 `fromSurface:false`）。Gamescope 游戏画面截图不包含当前 Steam 插件层，因此不能据此验收插件布局。

实机 grid 可用宽度约 276.01 CSS px，双列间隔 8px，每列约 134.01px。Steam 的 `button.<native-class>.DialogButton` 使用 `min-width:160px`，其选择器优先级高于原来的 `.hhd-panel .hhd-module`。最终按钮仍为 160px，相邻卡片重叠约 18px，右列越出 grid 约 26px。实测按钮高度约 100px，没有证据表明高度是此次原因。

修复前，在真实 DOM 上运行按钮两两相交和 grid 边界检查，报告：

```text
tdp overlaps __compute; __compute: outside grid;
rgb overlaps __screen; __screen: outside grid;
shortcuts overlaps gamemode; gamemode: outside grid;
hhd overlaps __diagnostics; __diagnostics: outside grid
```

## 修复

- 卡片规则改为 `.hhd-panel .hhd-grid button.hhd-module.DialogButton`，覆盖 Steam 原生最小宽度；同时指定最大宽度、自动高度和边框盒模型。
- 只对卡片背景、前景和焦点描边使用局部强制规则，避免 Steam 的 enabled/active/gpfocus 状态把焦点卡片变为白底、弱对比说明文字。
- 同步提高落单宽卡片规则的优先级，保持其 66px 最小高度。
- 本地预览加入实机采集的原生按钮 CSS 关键规则，并故意在插件样式之后加载。此前的简化预览缺少这些规则，漏掉了本次兼容问题。
- `tools/verify_ui.py` 更新为 11 个模块，并增加 grid 父边界检查；截图方式改为能够捕获 Steam UI 的模式。

## 部署与结果

仅替换掌机 `/home/deck/homebrew/plugins/hhd-decky/dist/index.js` 的 CSS 字符串，保留文件其他内容；先校验原文件 SHA-256，再备份、原子替换，保留所有者与权限。备份：

```text
/home/deck/homebrew/plugins/hhd-decky/dist/index.js.before-grid-width-20261118-164733
```

当前 Steam 会话同步加载同一份局部 CSS，未重启游戏、Steam、Decky 或 HHD，也未更改硬件参数。磁盘修复会在以后正常加载插件时生效。

修复后实测双列按钮宽度约 134.01px，落单卡片约 276.01px。11 个首页入口全部通过互不重叠、父容器边界和内容溢出检查。随后逐个进入 11 个子页面，验证返回导航和可见 button/input/slider 的水平边界；全部通过，无新 Runtime.exceptionThrown。每个页面都保存了真实 Steam 截图；人工复看首页、快捷手势和 HUD 页面。

本地证据位于 `artifacts/remote-ui-overlap-before.png`、`artifacts/remote-ui-audit/`（含 12 张截图及 report.json，不随安装包分发）。该检查只导航页面，没有切换开关、调整功耗、操作配置或执行系统动作；不宣称已逐一验证所有硬件功能。
