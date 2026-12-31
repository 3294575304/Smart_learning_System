# Windows 本机部署

本机生产构建默认将 Node.js 老生代堆上限设为 8192 MiB，按需分配。可在启动前通过 `$env:NODE_OPTIONS="--max-old-space-size=6144"` 自行指定上限。脚本保留已有选项，Next.js 构建成功或失败后都会恢复原值。

本目录用于把 Next.js 应用和长任务 worker 运行在当前 Windows 电脑上，复用已经作为 Windows 服务运行的本机 PostgreSQL。需要 Python 判题时，可选启用 SSH 隧道访问远程 gVisor 执行器。

启用远程沙箱时的拓扑：

```text
浏览器 -> 127.0.0.1:<应用端口> Next.js -> PostgreSQL 127.0.0.1:5432
                                  -> 本机判题 worker
                                  -> SSH 127.0.0.1:18788
                                  -> 远程 gVisor 127.0.0.1:8788
```

安装脚本默认不连接远程沙箱，只构建并启动 Web 和后台 worker。需要 Python 判题时，显式传入 `-EnableSandbox`；此模式还会启动判题 worker 和 SSH 隧道，并要求配置远程 SSH。生产模式会把应用构建到独立的 `.data/next-production`，避免与日常 `npm run dev` 共用 `.next`。应用优先使用 3000 端口；若端口被占用或被 Windows 保留，则从 3100–3199 中选取可绑定端口。成功后脚本输出 `APPLICATION_URL`，运行时端口保存在私有的 `service-config.json`。数据库 migration 需先完成：

```powershell
npx prisma migrate deploy
```

手动准备并启动本地任务：

```powershell
powershell -ExecutionPolicy Bypass -File deploy/windows-local/install-local-deployment.ps1
```

仅启用远程沙箱时需要 SSH 私钥和已核验的远程主机指纹文件。私钥默认位于仓库旁的 `<仓库目录>材料\codex.pem`（例如 `D:\智学系统材料\codex.pem`）；如在其他位置，请传入 `-SshKeyPath`。主机指纹文件默认使用 `$HOME\.ssh\codex_sandbox_known_hosts_20260808`；如在其他位置，请传入 `-KnownHostsPath`。不要创建空文件或直接使用未经核验的 `ssh-keyscan` 输出。启用方式：

```powershell
powershell -ExecutionPolicy Bypass -File deploy/windows-local/install-local-deployment.ps1 -EnableSandbox
```

仅在已经确认独立生产构建完整、只需重启或更新任务设置时，才可传入 `-SkipBuild`。

本地开发可传入 `-Dev`。Web 使用 Next.js 开发服务器，保存页面、组件、样式或 API 后即可更新。两个 worker 仍使用构建产物，修改其源码后需要重新构建并重启。

本机启停脚本的默认模式和参数以本机文件为准。若启动时需要重新生成 Prisma Client，先停止本项目的计划任务，再调用下列命令清理残留服务。确认生成成功后再清理旧构建。

```powershell
& (Join-Path $RepoRoot "deploy/windows-local/stop-repository-processes.ps1") -RepoRoot $RepoRoot -SandboxHost $SandboxHost -IncludeDevelopment
```

`$RepoRoot` 为仓库根目录，`$SandboxHost` 与安装脚本的隧道目标一致。对于用相对路径启动的 Next.js 和 worker，脚本只停止已加载本仓库 Prisma 引擎的服务。其他项目、Prisma Studio 和普通脚本会保留。如果生成仍报 `query_engine-windows.dll.node` 重命名失败，请检查这些程序是否仍在使用本仓库。

默认任务为 `Zhixue-Next` 和 `Zhixue-Background-Worker`。启用远程沙箱后还会启动 `Zhixue-SSH-Tunnel` 和 `Zhixue-Judge-Worker`。所有任务均无开机、登录或定时触发器。手动启动智学系统时，Web 启动脚本会同时启动后台任务。运行中后台进程异常退出时，守护脚本会重试。如果守护脚本本身异常退出，任务计划程序会每分钟重试一次，最多 999 次。使用停止脚本主动停止后，需手动再次启动系统。任务通过 `IgnoreNew` 保持单实例。

运行时配置保存在被 Git 忽略的 `.data/local-deployment/service-config.json`，安装脚本会为该文件单独关闭 ACL 继承，仅允许当前用户和 SYSTEM 读取。日志保存在同目录的 `logs` 下。脚本不会输出远程执行器密钥或后台任务密钥。

根目录 `start-all.ps1` 和 `stop-all.ps1` 都是机器相关的本机运维脚本，已从 Git 跟踪中移除并由 `.gitignore` 忽略；仓库部署请使用上文的 `install-local-deployment.ps1`。安装后可在 Windows 任务计划程序中手动停止四个 `Zhixue-*` 任务。本机如保留脚本化启停文件，应单独维护且不要提交。

重新登录或重启 Windows 后任务保持停止，需按本机部署流程再次启动任务。如果未来确实需要无人登录自启，应另行设计服务账户和 ACL，不应在手动部署脚本中隐式启用。

健康检查：

```powershell
Get-ScheduledTask -TaskName 'Zhixue-*' | Select-Object TaskName,State
$config = Get-Content .data/local-deployment/service-config.json -Raw | ConvertFrom-Json
Invoke-WebRequest "http://127.0.0.1:$($config.appPort)/login" -UseBasicParsing
Get-NetTCPConnection -State Listen | Where-Object LocalPort -in $config.appPort,5432,18788
```
