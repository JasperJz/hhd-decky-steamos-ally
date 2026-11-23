# 2026-11-15 独立审核与退出卡死现场

结论：MAKO 真实计数方向可保留，GLM 确实执行了部署，但当前 HHD 工作区不宜直接作为验收完成版提交。下面依据为本轮直接读取、执行或复现，不依赖 GLM 的口头报告。本轮未改生产代码、未替换引擎库。

## 审核发现

### P2：异常 JSON 结构会终止采样任务

位置 `mako_hud.py:144-145`、`performance_hud.py:65-66`。

JSON 语法合法不保证是对象。将当前有效 context 的 status JSON 设为 `[]`，第二次有差分采样时 `state.get` 抛 AttributeError；`spatial_scaling` 为 null/数组也同样。reader 不捕获 AttributeError，sample_loop 仅捕获 OSError，任务退出，此后不会自动每秒采样，直到 HUD 切换或插件重载。已用临时目录和真实 FrameMetricsReader 复现 `AttributeError: 'list' object has no attribute 'get'`，没有修改设备 runtime-state。

建议：验证 JSON root/子字段类型；局部降级面积为0；确保单个坏 context 不终止采样。补正确回归测试。

### P2：计数器回退后仍返回旧速率

位置 `mako_hud.py:137-153`。

有效采样得到30/120后，同 identity 计数回退到0，负 delta 跳过新计算，却没有删除 self.samples 内旧速率，接着照常返回旧30/120（最长到其4秒过期）。实际复现输出 AFTER_RESET 仍 status=measured、timestamp为旧值。既有 reset 测试是在新 context 尚未有 measured 样本时回退，漏掉本路径。

建议：检测计数/时间回退时删除该 identity 的旧样本，重新 warm-up。不要把生产引擎通常不会回退当成测试已覆盖的依据。

### P2：root 的焦点查询每秒创建 PAM/logind session

位置 `mako_hud.py:70`。

设备上直接 xprop 失败，每秒 runuser 回退成功；现场 journal 出现每秒 session opened/closed、Started Session、Deactivated。旧遥测文件即使 owner 已死，只要 glob 非空就继续查询焦点。运行期间会持续派生进程和写系统日志，因此“开销可忽略”不能只根据 HHD Python 进程 CPU 快照下结论，子进程及日志开销未计入。

建议：先过滤有效活 owner，再查询焦点；使用不逐次建立 PAM 会话的最小权限访问方案，或维护会话用户侧持久查询通道。替代方案须实机验证 X 授权，不要简单取消前台匹配。尚无证据它直接造成这次 Steam 卡死。

### P3：用户提示与新实现冲突

`performance_hud.py:101` 仍要求“开启启动诊断并重启游戏”，还解释动态 FG req；新实现完全不读诊断日志。应说明需要支持遥测的 MAKO 引擎、INPUT/OUT 含义及 N/A 场景。交接文档顶部新增“已部署”，后文仍写“未部署”，也需要整理。

其他健壮性风险：`_snapshot` 和 `_held_lock` 在 fstat 前 blocking open，FIFO 可使 worker 永久等待；JSON sidecar read_text 没有限长/拒绝非普通文件。当前目录是 deck 可写，插件为 root。优先采用 nofollow/nonblock、fd验证、限长读取。此点为代码推导，本轮没有在生产目录构造 FIFO。

## 已独立核实的事实

- 本地 `python -m unittest discover -s tests -v`：44/44通过。本轮同时复现上述两个未覆盖路径，故44通过不等于无缺陷。
- ROG：hhd-power active；hhd4.1.12、adjustor4.0.1；uinput源码仍含 input-cache 修复 marker。
- HHD 插件版本0.3.0-local.1；MAKO插件版本5.0.0。两个 HHD Python 文件按LF归一化 hash 与本地逐一一致。
- 四个已安装 MAKO FG/scaling 64/32库 hash 与 clang-stage64/32 一致，并符合 development-renderer.json receipt。开发模式开关为True。确实装了本地引擎覆盖，不只是修改源码。
- 官方 active-renderer.json 仍标5.0.0，archive SHA c59eda9681aab614474fc74a99194fe6445190fcea500eed89367e09b299fb9f，payload SHA935674cbc839622581ed16be4c6f15fb48ff6bfd9847839604d4695c211cc925。
- receipt 的 package_sha256 / active_renderer_sha256 是元数据文件内容哈希，不是上述 archive/payload 值，不能直接比较后误判版本更新。
- `/tmp/mako-clang-verify.log` 有此前98%失败记录及后续100%80项通过记录、PORTABLE_TESTS_AND_ABI_OK。是已有日志证据，本轮没有重跑80项，也没有重做游戏内FG切换验收。
- 首次部署与两次增量修复备份确实存在。manifest 中旧 mako_hud.py hash对应首次部署，不等于最终版；本轮最终版已另核对本地/设备一致。

## 本轮捕获的真实卡死（21:55至21:58，新西兰当地时间）

用户报告 ROG 卡死时，SSH正常，内核没有近12分钟GPU reset/timeout，约5.8GB MemAvailable，未见内存压力持续阻塞。

游戏是 Wuchang Fallen Feathers（Steam AppID2277560），21:55:39日志明确移出运行列表；进程列表没有游戏/Wine残留。截图却仍显示游戏主菜单。gamescope focused/focusable属性为空，Steam窗口树仍在。

所有读取到的物理/虚拟手柄 active_keys=[]。HHD active，仅见 rumble effect未上传警告。Steam日志确有 chording 条目，但同时也有 Guide sent to JS；仅凭这一行不能认定HHD又卡键。

Steam界面子进程 PID3232（父2952）RSS 从约3.4GB继续涨到4.4GB，VmHWM曾4.2GB以上；主线程running，界面CDP评估未返回。游戏已退出仍保留最后画面。

保存日志后，仅向已核对身份的3232发SIGTERM；未重启HHD、未重启gamescope、未重启系统。Steam自动重建界面子进程77539，RSS约499MB；CDP立即恢复响应，focus回到Steam，截图恢复Steam库。用户随后确认“已经成功退出来了”。

这支持：此次故障直接涉及 Steam UI 子进程失去响应，不能归结为物理按键持续按下或整机死机。尚不能区分 Steam 本体、主题、Decky前端插件或其他注入逻辑的责任；杀进程恢复不是根因修复。也不能排除游戏/MAKO退出状态触发UI某条异常路径。

远端现场保留 `/home/deck/.cache/rog-hang-review-20261115/`（renderer status/cmdline、controller_ui、console-linux、gameprocess、kernel等），本地辅助日志 `D:/Projects/Steamos/diagnostics/rog-exit-2026-11-15/review-hang-*.log`。诊断输出及报告不要包含鉴权token/密码。

## 建议接下来做什么

先修复以上reader健壮性及提示，再提交；保留已有输入释放修复与真实计数方案。不要为了本次卡死直接切换InputPlumber或宣称HHD有罪。下一次复现对Steam界面做有界CPU/heap采样，并逐步隔离Decky前端/主题因素；避免再把结束游戏的一次成功等同退出卡死根因已解决。MAKO/HHD当前部署都保持原样，便于继续定位。
