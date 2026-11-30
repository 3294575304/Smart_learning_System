# 智学课堂 · 上云部署步骤

> 部署形态：单机 Docker Compose（Web + 长任务 worker + 判题 worker + PostgreSQL）。
> 镜像内已包含 Next.js standalone 产物与两个 worker 的构建结果。
> 多副本前必须先改造对象存储与验证码存储，见 `docker-compose.yml` 头部说明。

## 0. 服务器要求

- Linux（Ubuntu 22.04 / Debian 12 已验证思路），Docker Engine 20.10+、`docker compose` v2
- 最少 2C4G；若在**服务器上**构建镜像，建议 4G 内存 + 4~6G swap（否则易被 OOM 杀掉）
- 放行 3000 端口，或前置 Nginx/Caddy 做 TLS 反向代理

## 1. 上传并解包

```bash
scp deploy-package-YYYYMMDD-HHMM.tar.gz root@<服务器IP>:/opt/
ssh root@<服务器IP>
mkdir -p /opt/zhixue && tar -xzf /opt/deploy-package-*.tar.gz -C /opt/zhixue
cd /opt/zhixue
```

## 2. 配置 .env（必做）

```bash
cp .env.example .env
```

至少修改这四项，否则容器起不来或被 `server-up.sh` 拦截：

| 变量                            | 要求                                                                 |
| ------------------------------- | -------------------------------------------------------------------- |
| `POSTGRES_PASSWORD`             | 随机强口令，不要用 postgres/zhixue 等弱口令                          |
| `BACKGROUND_JOB_WORKER_SECRET`  | **≥32 字符**，不能用模板值，否则长任务 worker 启动即失败             |
| `AI_PROVIDER` / `AI_API_KEY`    | 填 `openai-compatible` + 真实 Key；保持 `mock` 则大纲/图谱/报告走降级 |
| `SANDBOX_EXECUTOR_URL`          | 编程题判题执行器地址；为空时不要启用判题 worker                      |

其余（上传目录、验证码目录）已由 `docker-compose.yml` 映射到数据卷，无需手工改。
**生产库禁止执行 `prisma db seed`。**

## 3. 构建镜像（二选一）

**A. 本机有 Docker（推荐，省服务器内存）**

```bash
docker build -t zhixue-app:latest .
docker save zhixue-app:latest | gzip > zhixue-app.tar.gz
scp zhixue-app.tar.gz root@<服务器IP>:/opt/
# 服务器上：
docker load -i /opt/zhixue-app.tar.gz
```

**B. 在服务器上直接构建**

```bash
sudo bash deploy/cloud/server-up.sh --build --swap 6
```

## 4. 启动

```bash
sudo bash deploy/cloud/server-up.sh --swap 6
```

脚本会依次：检查 `.env` → 按需创建 swap → 启动 db → 执行 `prisma migrate deploy` → 启动 web 与长任务 worker → 轮询 `/api/health` 最多 150 秒。
需要判题 worker 时追加 `--with-judge`。

## 5. 初始化超级管理员（仅首次）

```bash
docker compose run --rm --entrypoint npx web tsx prisma/bootstrap-super-admin.ts
```

超级管理员只能由该脚本产生，不通过注册或名单导入创建。

## 6. 验收

```bash
docker compose ps                                   # 所有服务 Up，migrate 为 Exited(0)
curl -fsS http://127.0.0.1:3000/api/health          # 返回 ok
docker compose logs --tail=100 web background-worker
```

浏览器访问 `http://<服务器IP>:3000`，用超管账号登录 → 系统开发日志页可确认数据库迁移版本。

## 7. 日常运维

```bash
docker compose logs -f web background-worker        # 日志
docker compose down                                 # 停止，保留数据卷
docker compose up -d                                # 再次启动
docker compose exec db pg_dump -U zhixue zhixue_classroom > backup-$(date +%F).sql   # 备份
```

数据都在命名卷里：`pgdata`（数据库）、`uploads`（课程文件与作业附件）、`captcha`（验证码）。
**`docker compose down -v` 会连同数据一起删除，不要在生产上执行。**

## 8. 升级发布

```bash
docker load -i zhixue-app-new.tar.gz      # 或服务器上 docker compose build web
docker compose up -d                       # migrate 会先跑增量迁移，成功后才启 web
```

回滚：`docker tag` 回上一版镜像后 `docker compose up -d`。迁移的向前兼容需按 migration 内容单独评估，必要时先备份。

## 9. 常见故障

| 现象                                    | 排查                                                                 |
| --------------------------------------- | -------------------------------------------------------------------- |
| `web` 反复重启                          | `docker compose logs web`；多为 `DATABASE_URL` 错或迁移未完成         |
| `migrate` 退出码非 0                    | 数据库密码与 `POSTGRES_PASSWORD` 不一致，或已有库的迁移历史被改动      |
| 长任务一直 pending                      | `BACKGROUND_JOB_WORKER_SECRET` 不足 32 位，worker 未启动               |
| 判题一直排队                            | `SANDBOX_EXECUTOR_URL` 不可达；执行器需独立主机 + gVisor              |
| 上传文件 404 / 重启后丢失               | `uploads` 卷未挂载，或误用了临时容器                                   |
| 健康检查超时                            | 首次启动需建库与建表，多等 30~60 秒；内存不足会拖慢启动                |
