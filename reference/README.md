# reference/dsh-ui-usage-billing

`@kenz1117/dsh-ui-usage-billing` 的源码克隆，保留用于排查计费面板问题。

> 本目录下的克隆**不入 git**（嵌套仓库会让外层只记录一个 gitlink）。克隆丢失时按下面命令恢复：
>
> ```bash
> git clone --branch v1.8.2 https://github.com/kenz1117/dsh-ui-usage-billing reference/dsh-ui-usage-billing
> ```

- 来源：`https://github.com/kenz1117/dsh-ui-usage-billing`
- 版本：`v1.8.2`（离线时 `git -C reference/dsh-ui-usage-billing describe --tags` 可复核）
- 运行中的插件来自 `profiles/web/node_modules/@kenz1117/dsh-ui-usage-billing`，**不读取本目录**；这里只是参考副本。
- 体积主要来自 `.git`（4.7M）与 `screenshots/`（3.6M）；删掉不影响 dsh 运行。

## 什么时候用它

- 面板数字不对，需要对照 `src/client/` 里的聚合逻辑。
- 想确认某个版本的字段/接口，直接 `git show v1.8.2:src/...`。
- 需要给上游提 issue 或自己打 patch 时，从这份干净克隆开始。

## 更新

```bash
cd /home/<user>/temp/reference/dsh-ui-usage-billing
git fetch --tags
git checkout <新版本 tag>
```

升级正式插件走 profile：改 `profiles/web/package.json` 里的版本 → `pnpm install` → 重启（见 `docs/DSH-FINAL-STATE.md` 升级清单）。