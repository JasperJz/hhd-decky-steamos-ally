# 2026-11-15 MAKO 输入/输出帧遥测验收

## 结论

按 `docs/20261115-frame-metrics-agent-handoff.md` 完成构建、部署与实机验证。MAKO 引擎现以 96 字节 lock-free mmap 文件（`<status>.json.frames`）发布真实累计计数；HHD 插件读取该文件按差分显示 `INPUT x -> OUT y`，替代已废弃的 verbose 日志解析。实机验证全部通过：FG 4x 时 `INPUT 30 -> OUT 120`，FG 关闭时 `INPUT 120 -> OUT 120`（不虚报），无 MAKO/退出/前台非游戏时显示 `N/A`，无残留与误读。

INPUT 定义为进入 MAKO 的 presents（可能含游戏内部 FG）；OUT 为向下层成功提交的 presents，不是物理屏幕刷新率。该定义与所有游戏的"原始帧"不存在通用对应关系。

## 构建（参考编译器 Ubuntu Clang14，候选已部署）

- clang64 完整 80 项 CTest **100% 通过**，含此前 Ubuntu GCC11 失败的 gamescope-scaling-surface 与 diagnostics-off 两项 attribution 测试（参考编译器下不复现，未屏蔽）。
- clang32 首次失败于 `std::atomic<uint64_t>::is_always_lock_free`：Clang14 对 32 位 x86 报保守宏值，但实际生成内联 `lock cmpxchg8b`（与 GCC 一致，无 libatomic 调用，已用汇编与 nm 验证）。修复：断言改用 `__atomic_always_lock_free(8, nullptr)`（断言真实 codegen 属性，非绕过），构建加 `-march=i686` 对齐 GCC 基线。
- ABI 检查：四库 GLIBC ≤ 2.35、GLIBCXX ≤ 3.4.30；64 位 ctypes 加载成功；32 位 NEEDED 依赖在 `/usr/lib32` 齐全。
- 远端源码与本地评审 diff 逐文件 sha256 一致（含此前漏传的 FRAME-METRICS.md）。

## 部署（可回滚，含来源记录）

- 四库（clang-stage64/32 的 render+scaling）→ `~/.local/share/mako-render/lib{,32}/`；`build_flavor.dev.py` → MAKO 插件；`mako_hud.py`、`performance_hud.py` → hhd-decky 插件；development-renderer.json receipt 已写。
- 备份链（`~/.local/share/mako-render/backups/`）：
  - `frame-metrics-20261115-211354/`：首次部署全量备份 + manifest（base_commit 61f9dc4、source_diff_sha256、toolchain、逐文件 sha）。
  - `focus-fix-20261115-212219/`、`focus-fix-20261115-213332/`：两次 mako_hud.py 修复的增量备份。
- 回滚：`sudo python3 /tmp/rollback-frame-metrics.py <backup-dir>`（脚本在 `D:/Projects/Steamos/diagnostics/rog-exit-2026-11-15/`，按 manifest 校验 sha 后恢复 uid/gid/mode，不存在的文件删除）。
- 部署后单独重载了 Handheld Daemon 与 MAKO - Frame Generation 两个 Decky 插件（`DeckyBackend.call('loader/reload_plugin', name)`，awaitPromise 改造过的 CDP），未重启 Steam。

## 实机验证（ROG Ally，SteamOS，AC1 经 Unifideck→Ubisoft Connect）

1. 菜单/无游戏：`INPUT N/A`，采样器每秒更新 fps.txt。
2. 游戏内：`INPUT 30 -> OUT 120`（FG 4x）。与引擎计数器独立采样一致（IN +30/s、OUT +120/s、gen +90/s；out=in+gen 自洽）。
3. FG 4x→0→4x：关闭后 `INPUT 120 -> OUT 120`（游戏直跑，无生成帧不虚报）；重开后回到 `INPUT 30 -> OUT 120`。conf.toml 已按原 sha 恢复。
4. 退出（SIGTERM 硬杀）：fps.txt 立即 `INPUT N/A`，无残留；stale `.frames` 因 flock 随进程释放被 reader 正确拒绝。
5. 重进：新 context 启动时旧 stale 文件被 prune（`44954-*` 消失、`68274-*` 新建），立即恢复真实读数。
6. 前台误读：好友弹窗抢焦点时正确转 `N/A`，后台游戏数据不外泄。
7. PID namespace：文件名 PID 与 xprop `GAMESCOPE_FOCUSABLE_WINDOWS` 前台 hostPID 一致（44954==44954），匹配成立。
8. Steam 键正常打开主菜单（BTN_MODE 注入验证）；所有虚拟/物理控制器 `active_keys=[]` 无卡键；输入修复未回退。
9. 资源：HHD 插件后端（采样器宿主）RSS 37.7MB、CPU 0.2% 单核（16 逻辑核），单次快照非持续基准。

## 实机暴露并修复的两个 reader 缺陷（均有回归测试）

1. **root 下 xprop 被 gamescope 拒绝**（X 授权仅授 deck 会话）：`_focused_pid` 增加 `runuser -u deck` 回退。
2. **采样时钟先取、计数器后读**：xprop+runuser 延迟使活引擎时间戳落在 `now` 之后约 30ms，`0 <=` 下界把活数据当未来时间戳拒收，永远停在 `INPUT --`。新鲜度下界改为 `-SKEW_NS`（2s），覆盖采样内延迟，过期上界 4s 不变。

本地全套 44 项 Python 测试通过（含上述两项回归）。前端 100 callback 测试沿用此前通过记录（本次仅后端改动）。

## 限制与未验证项

- OUT 不是物理屏幕实际显示帧率；SteamOS/MangoApp 系统 FPS 独立保留。
- PID namespace 匹配仅在 AC1（未隔离 PID ns）验证；若未来某游戏在独立 PID ns 中运行且 MAKO 写入容器 PID，将显示 `N/A`（安全侧失败，需另配映射）。
- `INPUT N/A` 也覆盖"FG context 未建立/禁用"的场景，此时无遥测文件属预期。
- MangoApp 画面内叠加显示未逐像素核验（fps.txt 为数据真源）；HUD 标签已改为"MAKO 输入 / 输出帧率"。
- 实测中 Steam 好友弹窗会夺取 gamescope 焦点，导致游戏期间短暂显示 `N/A`——这是前台匹配的正确行为，不是缺陷。

## 未提交状态（待原 agent review）

两仓库改动均未提交：HHD 仓库（reader、两处修复、44 项测试）与 MAKO 源码仓库（遥测实现、static_assert 修正）。按交接要求不由本 agent 提交/推送/发布。

## 2026-11-15 独立审核（`20261115-independent-review.md`）处置记录

审核三个 P2、一个 P3 与附加健壮性项，全部先复现定位、修复、加回归、实机验证后重新部署（备份 `backups/review-fixes-20261115-221438/`，插件已重载）。

1. **P2 异常 JSON 终止采样**：本地复现 `[]` 根与 `spatial_scaling: null` 两形态均抛 `AttributeError` 且逃出 `read()`。修复：sidecar 读取改为独立 `_sidecar_area()`——O_NOFOLLOW|O_NONBLOCK 打开、fstat 限 1MB、逐级 `isinstance` 校验（dict/int，排除 bool），失败局部降级面积 0。回归：五种异常形态（含数组子对象、字符串宽高）不抛异常、不阻断其他 context、面积 0。另在 performance_hud 采样循环加 `except Exception`（带 stderr 痕迹），保证 reader 未来缺陷不再终止任务。
2. **P2 计数回退返回旧速率**：本地复现 reset 后最长 4 秒继续返回旧 measured。修复：时间戳回退、计数负增量、比例不可能（gen>out、≥10000）三类路径均 `samples.pop(identity)` 重新热身。回归：reset→waiting→热身出新速率。
3. **P2 每秒 PAM/logind 会话**：实测 runuser 每次 ~5 条 journal（5 次 25 条）；实测 `setpriv --reuid/--regid/--init-groups` 10 次 **0 条 journal** 且能读焦点。修复：回退链 xprop→setpriv（无 PAM）→runuser（兜底）；且先过滤活 owner，只有存在活 context 才查询焦点（stale 文件不再触发任何子进程）。实机：空闲 20 秒与游戏运行期间 journal 的 runuser/session 均为 0；游戏内读数 `INPUT 31 -> OUT 119` 正常。
4. **P3 提示文案**：改为说明需遥测版引擎、INPUT/OUT 含义与 N/A/-- 场景；删除已废弃的"开启启动诊断"与 FG req 说明。交接文档正文的"未部署"表述已同步修正。
5. **附加健壮性（审核代码推导项）**：`_held_lock`/`_snapshot`/sidecar 打开全部带 O_NONBLOCK（FIFO 无法挂起 worker）+ O_NOFOLLOW + 限长读取。FIFO 场景未在生产目录实测（Windows 无法 mkfifo），属防御性修复。

## 2026-11-15 复审（第二轮）处置记录

复审确认上轮大部分修复有效（49 项通过、前端通过、部署哈希一致、ROG 实测 FIFO 三入口不阻塞），另指出两处代码遗漏与一处结论过强，本轮逐项复现后修复并重新部署（备份 `backups/review-fixes-20261115-222923/`，插件已重载，实机游戏内 `INPUT 30 -> OUT 120` 与 journal 静默复验通过）：

1. **采样持续失败仍显示旧帧率**：复现持续异常后 fps.txt 卡在旧 `INPUT 30 -> OUT 120`。修复：`sample()` 捕获读取异常后立即发布 `INPUT N/A` 并调用新增的 `FrameMetricsReader.reset()` 清空差分历史；恢复正常后干净热身。
2. **计数回退受 0.25s 窗口限制**：复现两份快照间隔 0.1s、计数归零时旧 measured 不清除。修复：`min(delta) < 0` 的回退检查提前到速率时间窗判断之前，任何窗口大小的计数回退都立即丢弃旧样本。
3. **文档结论过强**：21:55 Steam UI 卡死的表述由"与 reader 无关"改为"尚无证据证明由 reader 引起，但未排除插件触发，根因未确定"（验证记录、交接文档、memory 同步）。

全套 52 项测试通过（49 + 本轮 3 项回归：微窗口回退、reset 语义、持续失败回落 N/A 并恢复）。本轮同样未改动引擎与 HHD 输入路径。

全套 49 项测试通过（44 + 本轮 6 项回归，其中 1 项为既有测试跨平台化改写）。审核中 21:55 的 Steam UI 卡死（Wuchang 退出后 UI 子进程 RSS 3.4→4.4GB 失响应，SIGTERM 重建恢复）：尚无证据证明由 reader 引起，但未排除插件触发，根因未确定；现场已留存审核文档，本轮未改动引擎与 HHD 输入路径，维持现场便于继续定位。
