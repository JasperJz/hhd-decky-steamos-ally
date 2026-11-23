# 后续工作交接：MAKO 输入帧 / 输出帧遥测

日期：2026-11-15。用户要求停止当前实现，将后续工作交给其他 agent；完成后由用户通知原 agent review。不要重做研究，不要覆盖现有未提交修改。

**状态（2026-11-15 22:00 更新）：后续 agent 已按本文档完成全部最小必要步骤并实机验证通过，详见 `docs/20261115-frame-metrics-verification.md`。** Clang 候选 80/80 CTest 通过（GCC11 的 attribution 失败不复现）；四库与 HHD 两文件已部署（备份与 manifest 在 `~/.local/share/mako-render/backups/frame-metrics-20261115-211354/` 等三处，回滚脚本 `rollback-frame-metrics.py`）；实机 `INPUT 30 -> OUT 120`（FG 4x）、FG 关 `120 -> 120`、退出/重进/前台误读/Steam 键全部通过。实机另修复两处 reader 缺陷（root xprop 回退 runuser；新鲜度下界 -2s 容差，均有回归测试，全套 44 项通过）。两仓库改动未提交，等原 agent review。MAKO 引擎侧仅一处新改动：static_assert 改用 `__atomic_always_lock_free(8, nullptr)`（Clang14 32 位宏保守但 codegen 为内联 lock cmpxchg8b，已验证）。

**状态（2026-11-15 22:35 二轮复审追加）：复审指出的两处遗漏已修复并实机复验**——采样持续失败时 fps.txt 立即回落 N/A 并清 reader 历史（新增 reset()）；计数回退检查先于 0.25s 时间窗，微小窗口内回退同样清旧值。21:55 卡死表述改为中性（未排除插件触发，根因未确定）。全套 52 项测试通过，重新部署备份于 `backups/review-fixes-20261115-222923/`，实机游戏内读数与 journal 静默复验通过。

**状态（2026-11-15 22:20 追加）：独立审核（`20261115-independent-review.md`）三项 P2 与 P3 已全部处置完毕并实机复验**——异常 JSON 终止采样、计数回退旧速率、每秒 PAM 会话（改 setpriv + 活 owner 门控，实测空闲与游戏期 journal 均零 session 条目）、提示文案与本文档"未部署"表述。全套 49 项测试通过，重新部署备份于 `backups/review-fixes-20261115-221438/`。审核记录的 21:55 Steam UI 失响应卡死尚无证据证明由 reader 引起、也未排除插件触发，根因未确定；现场已留存，引擎/输入部署保持原样。

## 用户目标和当前边界

ROG 上退出刺客信条时曾出现画面停留、Steam 键失效。用户还关心 HHD 输入接管与资源占用，以及原始帧率显示时有时无。用户偏向 MAKO 提供帧率数据，但要求兼顾无法开启 MAKO 的游戏。

已完成并部署的是 HHD 缓存手柄按键释放修复。MAKO 遥测与 HHD 显示改动也已随 2026-11-15 晚间两轮部署上线（详见顶部状态与验证记录），但两仓库源码仍未提交。没有切换到 SteamOS InputPlumber；HHD 仍负责输入。

## 仓库和证据

- HHD 插件仓库：`D:/Projects/hhd-decky-steamos-ally`，有未提交修改，禁止 reset/clean 或整体覆盖。
- MAKO 源码：`D:/Projects/mako-research-source`，分支 `fix/frame-telemetry`，基于已部署 render-v5.0.0 的提交 `61f9dc4dca37bdd46bf3c7d0c833ee5301bc8e9b`。先遵循其中 AGENTS.md；不要改渲染算法来绕过测试。
- 研究报告：`docs/20261115-frame-generation-research.md`，已有 GitHub 一手来源与限制说明。
- 输入修复验证：`docs/20261115-input-cache-verification.md`。
- 远程工具及构建脚本：`D:/Projects/Steamos/diagnostics/rog-exit-2026-11-15/`。
- SSH 入口：`D:/Projects/Steamos/rog-remote.py`，参数为本地 shell 脚本路径，可选 `--sudo`。凭据由现有脚本读取，**不要输出凭据或读取打印旧脚本全文**。shell 文件上传要去 BOM、转 LF。

## 已完成的 HHD 修复：保留

现场发现 ASUS N-KEY F17、HHD 虚拟背键、Steam 虚拟 Y 持续按下，Steam 日志出现 `Guide button skipped due to chording`。用户已松手。重启 hhd-power 后清除，用户确认 Steam 键恢复。InputPlumber 当时 inactive/masked，没有证据证明两个服务同时持续抓取。

根因证据是 HHD 4.1.12 缓存虚拟 uinput 设备时没有释放键。补丁缓存前对 EV_KEY 发送释放并 syn。真实隔离 uinput 回归测试修复前失败、修复后通过；自动睡眠唤醒及刺客信条启动/菜单退出也通过。

相关文件：`maintenance/install_input_cache.py`、`maintenance/repair-hhd.sh`、`tests/test_input_cache.py`、`tests/fixtures/hhd_uinput_close_4_1_12.py.txt`、`tools/probe_input_cache.py`，以及 README/NOTICE。已部署，原文件备份 `/var/lib/hhd-trial/input-cache-uinput-original.py`。实际 Python 包在 `/home/deck/.local/share/hhd/venv/lib/python3.14/site-packages`。

HHD 接管与 InputPlumber 的永久切换尚未实现，留作独立任务。此前资源单次采样约 HHD PSS45MiB/单核2%，MangoApp36MiB/单核7.8%；机器16逻辑核，这不是持续基准，不能据此声称异常泄漏或零开销。

## 为什么更换 FPS 数据源

旧 HHD 读取 MAKO 可选 verbose 日志；设备日志最后更新 Nov10，而启动器默认 `MAKO_PRESENT_DIAGNOSTICS=0`。这是显示间歇失效的直接解释。已有 schema5 runtime-state JSON 只在状态切换更新，mtime 不能当心跳；不要恢复到日志解析或乘数估算。

没有通用方法识别所有游戏内部 FG 的原始帧。新定义必须明确：INPUT 是进入 MAKO 的 presents（可能已经包含游戏内部 FG）；OUT 是向下层成功提交的 presents，**不是物理屏幕实际显示帧率**。SteamOS/MangoApp 系统 FPS 独立保留。

## MAKO 遥测代码（已部署，源码未提交）

修改：`engine/mako-render/src/runtime_status.{hpp,cpp}`、`src/swapchain/present.cpp`、`src/swapchain/present/generated_frames.cpp`、`src/swapchain/present/retirement.cpp`、`src/swapchain/swapchain.hpp`、`tests/runtime_status_tests.cpp`、`engine/docs/RUNTIME-TRANSITIONS.md`、`MAINTENANCE.md`。

新文档 `engine/docs/FRAME-METRICS.md` 未跟踪，基于 git diff 的上传器没有上传它；后续别漏掉。

复用 RuntimeStatusPublisher 生命周期和 owner lock。仅 FG context 创建同名 `<status>.json.frames` 文件，exclusive/nofollow、0600、mmap96字节，不新增线程/逐帧日志。schema5 JSON 保持兼容。退出时 unmap/unlink，启动清理识别失效 owner。

96字节是12个 lock-free atomic uint64，小端：

| 槽位 | 内容 |
|---|---|
| 0 | magic `0x315350464f4b414d`，字节 MAKOFPS1 |
| 1 | schema 1 |
| 2 | seqlock 序号，奇数写入、偶数完成 |
| 3/4/5 | PID / process start ticks / context |
| 6 | 最后事件 CLOCK_MONOTONIC/steady ns |
| 7 | 累计 INPUT |
| 8 | 成功提交的生成帧累计数 |
| 9 | 成功提交的所有 OUT 累计数 |
| 10/11 | 保留 0 |

INPUT 在 Swapchain::present 入口计数。queuePresentWithRetirementFence 包装器只对 VK_SUCCESS/SUBOPTIMAL 计 OUT；内部递归转 Impl，避免重复计数；生成帧调用传 generated=true。需 review 计数语义与所有生命周期。

最近补充：optional mmap 构建失败不影响渲染；仅成功拥有文件后记录路径；移动构造/赋值使用 std::exchange 清空原路径，避免 moved-from 析构删除活文件。新增 move 生命周期测试。最新跟踪文件已上传到远端源码后才启动 Clang 构建。

## HHD 显示代码（已部署，源码未提交）

`mako_hud.py` 用 FrameMetricsReader 替代旧日志解析：双读96字节校验序号、schema、文件名身份、owner lock、4秒 monotonic 新鲜度；按真实累计差分算速率。初次采样不能显示历史均值。最多64 contexts，不叠加多个 surface。

前台 PID 从一次有0.3秒超时的 xprop 读取 GAMESCOPE_FOCUSED_WINDOW / GAMESCOPE_FOCUSABLE_WINDOWS（三元组 window/appid/hostPID）。只选前台 PID，优先 source-area 最大的主 surface。无遥测文件不调用 xprop；未知 PID 安全显示 N/A。**PID namespace 匹配尚未实机验证**。

无 MAKO/无匹配 owner 显示 `INPUT N/A`；初始/等待显示 `INPUT --`；有效显示 `INPUT 30 -> OUT 120`。退出、重置、前台变化和睡眠都清历史，避免旧数据冒充当前帧率。

`performance_hud.py` 每秒采样，明确读 `/home/deck/.config/mako-render/runtime-state`（Decky 可能以 root 运行），原子更新 fps.txt，沿用现有 MangoApp exec。有 stop event + publish lock，防止 unload 后后台 worker 写回旧值。标签改为 MAKO 输入 / 输出帧率；保留系统 FPS。

最新7项 reader 测试和10项 performance 测试通过。此前全套39通过；增加前台/睡眠/unload 测试后尚需最终全套一次。前端100 callback 测试曾通过，后续改动仅 backend。

## 隔离远端构建与当前风险

全部工具链只解压到 `/home/deck/.cache/mako-frame-build/`，没有安装到系统分区。源码在其 `source/`。Vulkan-Headers 固定 v1.4.365；发行版1.4.350不满足项目 gate。

1. Arch GCC16 构建：64/32及 sanitizer 通过；完整80项 CTest 最终分别运行通过。但产物需要较新 GLIBC/GLIBCXX，**不要部署**。
2. Ubuntu22 GCC11 构建：portable64/portable32、portable-stage64/32。ABI 较旧，但完整测试78/80，gamescope-scaling-surface 和 diagnostics-off 的 multi-swapchain attribution 断言失败。原因未确认，不能绕过测试，也不能把这批当最终候选。
3. 改用项目参考 Ubuntu Clang14，仍使用 Ubuntu22 sysroot。目录 `clang64`、`clang32`，候选 **仅使用** `clang-stage64/lib/` 和 `clang-stage32/lib/` 中 FG/scaling 四个库。构建脚本本地 `build-portable-metrics.sh`，远端 `/tmp/mako-build-portable-metrics.sh`。需要先确认构建是否完成，再增量恢复。

用户要求停工后已发出停止本次临时构建 user units 的命令；其返回在上下文压缩时不可见，**不能假定所有构建成功或停止成功**。先做短状态查询，勿盲目启动第二份构建。服务名：mako-frame-portable、mako-frame-portable-test、mako-frame-sanitize、mako-ubuntu-toolchain、mako-frame-native-build、mako-frame-native32、mako-frame-recheck、mako-frame-build-tools、mako-frame-tools32。均为本次工具使用，通常 --collect。

日志 `/tmp/mako-portable-build.log` 混合追加 GCC11 和 Clang 运行，必须看末尾/编译器。`/tmp/mako-portable-test.log` 仍是旧 GCC11 的失败，不能归到 Clang。`/tmp/mako-sanitize.log` 可核对最近 sanitizer。

`verify-portable.sh` **仍指向旧 portable 目录**，必须改指 clang 后使用：完整 CTest；四库 ABI 最大 GLIBC<=2.35、GLIBCXX<=3.4.30；64位 ctypes 加载。32位也要检查依赖。参考编译器构建的全套测试尚未完成，不能部署前跳过。

## 已准备但未执行的部署

本地 `deploy-frame-metrics.py`、`upload-frame-deployment.py`。下一位先读并 review，不能只按文档盲跑。

脚本拟用 MAKO 官方 managed_install_transaction / copy_managed_file_atomically / record_development_files；获取标准安装锁；确认没有进程映射现有引擎库；持久备份路径/权限/owner/SHA；部署 Clang 四库及 development build_flavor 模板，写 development-renderer.json receipt；更新 HHD 两个 Python 文件并保留 HUD 其他字段；失败回滚。

备份目标 `~/.local/share/mako-render/backups/frame-metrics-时间/`。不改公开发布版本和官方 active-renderer/installed-engine baseline 元数据。官方 archive SHA `c59eda9681aab614474fc74a99194fe6445190fcea500eed89367e09b299fb9f`，active payload SHA `935674cbc839622581ed16be4c6f15fb48ff6bfd9847839604d4695c211cc925`。必须记录源码基线、补丁 hash、编译器、实际四库 SHA 供 review。

实际引擎位置 `/home/deck/.local/share/mako-render/lib/`、`lib32/`；HHD 插件通常 `/home/deck/homebrew/plugins/` 下，部署脚本有具体定位。不要混淆缓存构建产物与已安装版本。

## 接手后最小必要步骤

1. 检查工作区 diff 和远端短状态，确认当前用户无游戏运行、候选构建是否中断；保留已有输入修复。
2. Review native counter hooks / 文件所有权移动 / reader 前台与 owner 选择；修正真实问题即可，不扩展研究。
3. 仅恢复 Clang 候选构建，跑其完整80项 CTest、ABI/依赖检查及最终 HHD 全套测试。若参考编译器仍出现 attribution 失败，诊断而非屏蔽。
4. Review 部署事务与回滚，做好 manifest，再部署。现有用户授权包含处理和测试，但当前原 agent 已暂停，不能假称已部署。
5. 单独重载 Decky 插件，不必重启整个 Steam。后端路由 `DeckyBackend.call("loader/reload_plugin", plugin_name)`；先 get_plugins 验证名称。预期 Handheld Daemon、MAKO - Frame Generation。本地 `rog-cdp.py` 的 Runtime.evaluate 当前 awaitPromise=false/5秒 timeout，异步调用须改或用状态轮询；不要输出鉴权 token。
6. 实机验证菜单无 MAKO -> N/A；刺客信条 INPUT/OUT 差分；FG 4x -> 0 -> 4x；游戏退出和重新进入不残留数值；前台无 MAKO 不误读后台；Steam 按键继续正常。配置修改前原样备份并恢复。
7. 测完记录实际结果、限制、资源采样及回滚办法，交用户通知原 agent review；不要擅自提交/推送/发布。

## 实机测试辅助信息

- `rog-relaunch.sh` 用 Steam URI 启动刺客信条：gameid15298248194954100736，shortcut appid3561900974。
- `rog-wait-game.sh` 最多30秒等进程 comm 前缀 AssassinsCreed。
- `rog-guide-test.sh` 通过受控短按 BTN_MODE 打开菜单；`rog-stuck-key-check.sh` 读取按键。
- `rog-cdp.py` 默认 SharedJSContext；可选第二参数选页面。MainMenu 页找到“退出游戏”，主 Steam 页找 trimmed text“确认”。之前 SteamClient.Apps.TerminateApp 调用没有生效，不要依赖。
- `rog-shot.py` 截图到 `D:/Projects/Steamos/rog-exit-screen.png`。
- 当前 MAKO `~/.config/mako-render/conf.toml` profile mako，FG lossless-scaling，multiplier4、adaptivefalse、target120、ultratrue、flow.7、basecap0、scalingfalse。尚未为 FPS 测试改配置。

## 完成标准

按键释放修复不回退；Clang 候选验证完成；仅在 MAKO 有可信新鲜数据时显示真实 INPUT/OUT；无 MAKO/禁用/退出/睡眠不假报原始帧；部署有可复原备份和明确来源；用户得到准确的实测报告。尚未获得这些证据前，不能写“已解决所有游戏原始帧检测”。
