# dsh-governance

治理环的**结构强制层**：把「高危操作该让人先看一眼」这件事做成 DeepSeek Harness 插件的一部分。

## 它做什么

在 `tools/pre-execute` 钩子上，对命中高危模式的工具调用返回 `{ kind: 'ask' }`，把决定权交回给你（宿主 approval 层会弹确认）。可在 **设置 → 内置插件 → 治理环** 面板里实时开关。

## 它**不**做什么（重要）

- **不做自动拒绝**（不注册 `ctx.tools.guard()`）：插件拿不到宿主真实 argv（`exec` 只有 `{name, arguments}`），文本匹配必可被 `sudo` / `bash -c` / 编码绕过。自动拒绝会给出「已拦截」的错觉。
- **不做 verdict 放行**：verdict 文件无签名，能写文件就能伪造。
- 只做「提醒层」：漏匹配 = 不多问（等价没装插件）；人批准即解决路径，语义诚实。

## 提醒哪些操作

- 改全局配置（`cordis.patch.yml`，含 shell 重定向/`sed -i`/`cp`/`mv`/`rm`/`ln`/`install` 等）
- 重启/停止 systemd 服务
- 全局安装/卸载 npm 包（`-g` / `--global`）
- 收尾提交时缺项（仅当 `closingState` 配置了收尾三件状态）

## 开关与状态

- 默认关闭。开关持久化在 `$DSH_HOME/dsh-governance/state.json`（0600），**优先级高于** `cordis.patch.yml` 的 `askEnabled` 默认值；面板点开关即时生效，不用重启。
- 路由用 `ctx.inject(['webServer'], cb)` **延迟挂载**：插件 `apply` 早于宿主 `provide('webServer')`，一次性探测必然为空（0.3.3 修的 I‑37）。
- 面板接口：`GET /dsh-governance` 读状态；`POST` `{action:'set', askEnabled:<boolean>}` 改开关。
  **路由刻意不挂在 `/api` 下**：宿主对 `/api` 有 prefix 鉴权（`dsh-client-connection` 的 `admit`），
  而 exact 路由优先于该层，挂进去等于绕过它。自防三道门：peer 回环 socket、Host 头回环
  （防 DNS rebinding）、POST 必须明确同源 Origin + `application/json`。

## 已知局限

文本层固有边界：未定义变量当动词、多轮嵌套变量、子 shell 里 `cd` 后改相对路径、自定义脚本体内的行为——这些情况可能漏问（不多问）。这不是安全边界，正常审批流程仍然有效。

（0.3.1 已补：命令替换 `$(...)`/反引号/进程替换/`find -exec`/`xargs` 内层命令、`sudo git` 等包装形式。）

## 测试

```bash
npm test   # node:test，75 项
```
