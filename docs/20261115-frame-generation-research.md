# Frame generation telemetry research — 2026-11-15

## Result

There is no single verified upstream Linux counter that supplies original FPS, generated submissions and unique displayed FPS for arbitrary MAKO/lsfg-vk games. Treat these as distinct measurements. Do not calculate any measured field from target FPS or configured multiplier.

Sources inspected at MAKO `81f1604bc7a2ad6322d37b8d03574d531647f724`, MangoHud `791f92016625c866323b35d01da3844531b6c237`, gamescope `0be04e4e968e5653d8c5a162a34bc5711cefaa2f`.

## MAKO runtime state is useful, but is not FPS telemetry

The runtime-state schema 5 publishes requested/applied profiles, phase, capacity, active flags, failure reasons, PID/start ticks/context and timestamp. It contains no measured FPS or frame counters. The publisher contract says writes occur only when state changes. Consequently, old mtime is normal during steady gameplay; a four-second TTL is inappropriate for this state. The boolean `frame_generation_active` is enabled policy + allocated destinations + backend not stopped; it does not prove generated frames were submitted during the latest second. [record and publisher contract](https://github.com/eugeniosegala/MAKO/blob/81f1604bc7a2ad6322d37b8d03574d531647f724/engine/mako-render/src/runtime_status.hpp), [JSON and lifecycle](https://github.com/eugeniosegala/MAKO/blob/81f1604bc7a2ad6322d37b8d03574d531647f724/engine/mako-render/src/runtime_status.cpp), [active flag construction](https://github.com/eugeniosegala/MAKO/blob/81f1604bc7a2ad6322d37b8d03574d531647f724/engine/mako-render/src/swapchain/status.cpp).

Use the upstream liveness strategy: compare PID/start ticks; where namespaces prevent that, use the associated held `.json.lock`. Scope context selection to the running game rather than taking the newest arbitrary context. [reader](https://github.com/eugeniosegala/MAKO/blob/81f1604bc7a2ad6322d37b8d03574d531647f724/plugin/py_modules/mako_plugin/runtime_state.py).

MAKO diagnostics are opt-in diagnostic events. Adaptive plan `generated` is a plan, and `projected_output_fps` is explicitly a projection. Recovery logs separately distinguish requested, admitted and presented generated frames. Neither sparse plan/recovery events nor thresholds on slow presents constitute a continuous FPS stream. [scheduler diagnostic emission](https://github.com/eugeniosegala/MAKO/blob/81f1604bc7a2ad6322d37b8d03574d531647f724/engine/mako-render/src/present_diagnostics.cpp), [generated delivery/recovery](https://github.com/eugeniosegala/MAKO/blob/81f1604bc7a2ad6322d37b8d03574d531647f724/engine/mako-render/src/swapchain/present/generated_frames.cpp), [slow-event threshold](https://github.com/eugeniosegala/MAKO/blob/81f1604bc7a2ad6322d37b8d03574d531647f724/engine/mako-render/src/swapchain/present/internal.hpp).

## MangoHud measures the side of the layer chain on which it runs

Above MAKO, MangoHud sees game presents and can show original FPS. Below MAKO, it sees output presents, including generated frames. This requires actual layer ordering, not merely selecting the setting: the MAKO documentation explicitly warns Vulkan loader 1.3.239 ignores the implicit-layer path and retains MangoHud below MAKO, so Count Real Frames Only still counts outputs there. It also documents version/architecture/integration restrictions. [upstream ordering documentation](https://github.com/eugeniosegala/MAKO/blob/81f1604bc7a2ad6322d37b8d03574d531647f724/engine/docs/LAYER-CHAINING.md#mangohud-frame-counting).

MangoHud main has ordinary present-based stats, not a universal native/generated classification. An open PR proposes frame-marker-based dual FPS using three Vulkan extensions; it is not merged and needs applications/layers emitting suitable markers. It cannot be assumed to solve external MAKO/lsfg-vk output universally. [ordinary counters](https://github.com/flightlessmango/MangoHud/blob/791f92016625c866323b35d01da3844531b6c237/src/overlay.cpp), [pending FG PR #2151](https://github.com/flightlessmango/MangoHud/pull/2151).

MangoHud's control socket accepts HUD visibility, logging and FCAT controls; it is not a numeric FPS query API. Hidden above-MAKO MangoHud plus CSV logging is an available bridge to an existing single HUD: CSV rows are flushed, and include FPS/frametime. However, its CSV `fps` is the global instantaneous reciprocal frametime; the visible HUD uses its own sampled frame count rate. Prefer averaging elapsed time/frame samples rather than averaging reciprocal FPS. Use a bounded sample interval rather than default per-frame logging, process-scoped files/control names, stale detection and cleanup. [control commands](https://github.com/flightlessmango/MangoHud/blob/791f92016625c866323b35d01da3844531b6c237/src/control.cpp), [CSV implementation](https://github.com/flightlessmango/MangoHud/blob/791f92016625c866323b35d01da3844531b6c237/src/logging.cpp), [configuration options](https://github.com/flightlessmango/MangoHud/blob/791f92016625c866323b35d01da3844531b6c237/README.md#environment-variables).

Version qualification matters: hidden HUD plus autostart logging was broken until PR #2189 merged October 28, 2026. An August binary may lack it; verify the deployed version or explicitly start logging via the socket and test the resulting rows. [fix and reproduction](https://github.com/flightlessmango/MangoHud/pull/2189).

## Gamescope sees compositor output, not original/generated identity

The gamescope control protocol v6 has `request_app_performance_stats` returning a recent interframe delta per app, not original/generated counters. MangoApp messages carry visible and application frametimes; neither field labels original/generated MAKO frames. In current source, output updates trigger on changed base-plane commit ID and exclude repeated reuse of that commit. This is closer to compositor-visible distinct frame delivery than counting game presents, but not proof of unique pixel content or a physical scanout measurement. Its separate scanout refresh field is refresh rate, not game FPS. [control protocol](https://github.com/ValveSoftware/gamescope/blob/0be04e4e968e5653d8c5a162a34bc5711cefaa2f/protocol/gamescope-control.xml), [output updates](https://github.com/ValveSoftware/gamescope/blob/0be04e4e968e5653d8c5a162a34bc5711cefaa2f/src/mangoapp.cpp), [MangoApp protocol](https://github.com/flightlessmango/MangoHud/blob/791f92016625c866323b35d01da3844531b6c237/src/app/mangoapp_proto.h).

Do not consume the MangoApp SysV message queue as an additional competing reader; ordinary queue receive consumes messages. Use an owned publication path or another supported stats source rather than stealing the overlay's samples.

## Recommended implementation direction

1. Immediately distinguish configured/enabled state, runtime-active state, and measured FPS availability. Missing telemetry is unknown, not zero or disabled. Runtime state uses process liveness, not FPS TTL.
2. For current stock components, a verified above-MAKO MangoHud provides original present rate; existing Gamescope/MangoApp output provides compositor delivery rate. Hidden logging can bridge original rate into one HUD after version/order validation.
3. For durable MAKO integration, add a small engine telemetry publication independent of verbose diagnostics: monotonic timestamp, PID/start/context identity, original present count, successful generated present count, total successful output present count, reset/sequence identity and runtime flags. Count delivery only after successful operations. Publish infrequently outside the per-frame hot path, with atomic replacement/shared memory or nonblocking IPC. Derive rates from counter deltas over monotonic elapsed time. Name it submitted/presented output rate; compositor feedback is separately required for displayed delivery.
4. Never infer output FPS as base*multiplier or target*anything. Adaptive scheduling, cap policy, warm-up, admission failures, fallback, oversupply and compositor dropping make those different quantities.

## lsfg-vk provenance

The old GitHub repository has moved and now contains a migration notice. Pin the installed build and inspect its corresponding archived/current source before making API claims. Its original dual-counter request was an unimplemented feature request, not an API guarantee. [migration notice](https://github.com/PancakeTAS/lsfg-vk), [original dual-counter issue](https://github.com/PancakeTAS/lsfg-vk/issues/166).

Above-MAKO means pre-MAKO present rate, not necessarily truly rendered original frames: if built-in game FG already produced frames before Vulkan presentation, an unmarked present counter includes those too. Neither chain position nor a multiplier can classify them universally. Validate with built-in FG disabled or trustworthy frame markers.


## 本机核对（ROG，2026-11-15 13:08，新西兰时间）

- 本仓库与已部署的 `mako_hud.py` 仍从 `~/.config/mako-render/present-diagnostics.log` 提取 `fixed-plan` / `adaptive-plan`，并在没有新样本 4 秒后隐藏。显示 INPUT 仍要求 output 字段也能解析。
- 实机该日志最后更新时间为 2026-11-10 00:52；`mako-run` 当前默认 `MAKO_PRESENT_DIAGNOSTICS=0`。因此当前无新的诊断数据可以供原始帧显示使用，不能把 `INPUT --` 解释为没有原始帧。
- `runtime-state` 文件存在，但 schema5 的实际内容没有 FPS/帧计数；不能直接替换为测量数据来源。
- 系统 MangoApp 二进制时间为 8 月 6 日；其是否含 10 月合并的隐藏日志修复尚未核实。文件时间本身不能证明代码版本。
- 本轮仅研究、读取现场，没有安装第三方 FPS fork、启用长期诊断日志或改变游戏启动链。

建议先以官方层顺序方案建立对照，然后选择隐藏 MangoHud 采集桥接，或在 MAKO 中实现独立于诊断日志的轻量计数接口。显示应分清“MAKO 输入”“输出提交”“合成器显示”，不能把目标帧率、倍率或输出请求频率当作测量值。
