# 2026-11-15 ROG Ally 输入缓存修复验收

## 结论

在 ROG 实际安装的 HHD 4.1.12 中复现并修复了一个确定缺陷：物理设备断连前若没有收到松键事件，`UInputDevice.close()` 将虚拟设备交给缓存时不释放按键；同一节点复用后，Linux 和 Steam 继续看到按下状态。这可使 Guide 被当成组合键处理。

这个缺陷与现场症状吻合，但不等于已证明所有历史退出卡死都由它导致。现场实体 N-KEY 设备也曾保留 F17 按下状态，设备/固件/驱动为何漏报释放仍未确定；本补丁防止此类状态穿过 HHD 的缓存重连边界，不修复所有上游漏报。

## 现场与版本

- ROG Ally RC71L，SteamOS 3.9.5，HHD 4.1.12。
- 实际后台：`/home/deck/.local/share/hhd/venv/lib/python3.14/site-packages/hhd/controller/virtual/uinput/__init__.py`。
- 当前控制器模式：Xbox Elite（uinput）；并非所有其他模拟模式都经过验证。
- 原始现场中，用户松开所有键后，物理 F17(187)、HHD 背键(710)、Steam 虚拟手柄 Y(308) 持续按下；Steam 反复记录 `Guide button skipped due to chording`。重建 HHD 后恢复。
- 故障时 InputPlumber 没有运行；未发现两个后台持续同时接管。HHD 重启脚本会短暂恢复 InputPlumber 再停用，这次没有修改其策略。

## 修复与备份

- `maintenance/install_input_cache.py` 校验版本、源码布局和补丁完整性；在进入缓存前，为设备支持的 EV_KEY 发送松开并同步，再沿用原缓存逻辑。
- 保留原虚拟设备，不设置长按超时，不改用户映射、TDP/风扇配置。
- 实机已安装并重启后台加载。原文件：`/var/lib/hhd-trial/input-cache-uinput-original.py`。
- 维护目录同步了安装器与 `repair-hhd.sh`，固定版本重装后会重新应用；没有执行重装。

## 验证结果

1. 修复前，`python -m unittest discover -s tests -p test_input_cache.py -v` 在真实 close 方法的缓存边界上失败：缓存时仍保留 Guide/Y/背键。
2. 实机使用 HHD venv 运行 `tools/probe_input_cache.py`，调用真实 HHD 类和 Linux uinput；临时设备在发送按键前独占隔离，测试按键不传给 Steam。修复前失败，内核 `active_keys()` 返回 `[308, 316, 710]`。
3. 安装补丁后同一实机测试通过（约 0.03 秒）：缓存时无按下状态；复用同一虚拟设备；新的 Y 按下/松开正常。
4. 全部 38 项 Python 测试通过；Node 前端验证 100 个原生控件回调及导航、颜色/HUD 等检查通过。
5. 12:37:01 自动睡眠唤醒完成，日志实际经过缓存/复用路径；连续三次采样无残留按键。唤醒中仍记录短暂 OSError 后恢复，补丁没有隐藏这些日志。
6. 唤醒后启动《刺客信条》，通过实际 HHD 虚拟手柄发送一次 Guide 按下/松开，Steam 菜单正常出现；通过菜单和确认框退出。随后确认 Assassin/Ubisoft/UMU 进程全部结束，按键状态归零；HHD active、InputPlumber inactive/masked-runtime。
7. HHD 维护脚本 `sh -n` 通过，安装器重复检查确认已安装。

尚未进行长期多轮睡眠压力测试，也未证明其他游戏的 GPU 故障已解决。此前《红色沙漠》的 GPU 访问异常属于独立证据，未在此次改动中处理。

## 回滚

先停止 `hhd-power.service`，将备份恢复到上面的实际 Python 3.14 模块路径，再启动服务。恢复前检查后续是否存在需保留的源码变更。若日后运行维护重装脚本，会重新应用补丁；彻底撤回时也需移除该维护步骤。
