#!/usr/bin/env bash
# 智学课堂 · 云服务器单机启动（docker compose）
#
# 在服务器上的仓库根目录执行：
#   sudo bash deploy/cloud/server-up.sh --swap 6 --stop-bots snowluma astrobot
#
# 参数：
#   --swap <GB>        确保存在 /swapfile（不存在才创建），推荐 4~6
#   --stop-bots <名字> 启动前停掉无关容器并取消其自动重启（可跟多个名字）
#   --build            在服务器本地构建镜像（内存紧张时不要用，优先本机构建后 docker load）
#   --with-judge       同时启动编程判题 worker（需已配置 SANDBOX_EXECUTOR_URL 与可达执行器）
#   --down             停止并移除本项目容器，保留数据卷（数据库与上传文件不丢）
#   --no-wait          启动后不等待健康检查
#
# 说明：
#   - 只编排 compose 里定义的服务，不删除任何数据卷。
#   - 首次部署必须先 `cp .env.example .env` 并填写 POSTGRES_PASSWORD。
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

BUILD=0
WITH_JUDGE=0
WAIT=1
DOWN=0
SWAP_GB=0
BOTS=()

info() { printf '\033[32m[zhixue]\033[0m %s\n' "$*"; }
warn() { printf '\033[33m[zhixue]\033[0m %s\n' "$*" >&2; }
die() {
  printf '\033[31m[zhixue] %s\033[0m\n' "$*" >&2
  exit 1
}

while (($# > 0)); do
  case "$1" in
    --swap)
      SWAP_GB="${2:-0}"
      shift 2
      ;;
    --stop-bots)
      shift
      while (($# > 0)) && [[ "$1" != --* ]]; do
        BOTS+=("$1")
        shift
      done
      ;;
    --build)
      BUILD=1
      shift
      ;;
    --with-judge)
      WITH_JUDGE=1
      shift
      ;;
    --down)
      DOWN=1
      shift
      ;;
    --no-wait)
      WAIT=0
      shift
      ;;
    -h | --help)
      sed -n '2,19p' "${BASH_SOURCE[0]}"
      exit 0
      ;;
    *) die "未知参数：$1（用 --help 查看用法）" ;;
  esac
done

command -v docker >/dev/null 2>&1 || die "未安装 docker"
docker compose version >/dev/null 2>&1 || die "docker compose v2 不可用"

[[ -f docker-compose.yml ]] || die "在 $ROOT_DIR 没找到 docker-compose.yml"

if ((DOWN)); then
  info "停止本项目容器（保留数据卷）"
  docker compose down
  docker compose ps
  exit 0
fi

# ---------- 前置检查 ----------
[[ -f .env ]] || die "缺少 .env：先 cp .env.example .env 再填写 POSTGRES_PASSWORD"
grep -Eq '^POSTGRES_PASSWORD=.+' .env || die ".env 里缺少 POSTGRES_PASSWORD"
if grep -Eq '^POSTGRES_PASSWORD=(postgres|zhixue|changeme|password)$' .env; then
  warn "POSTGRES_PASSWORD 仍是弱口令，正式环境请换成随机字符串"
fi
grep -Eq '^BACKGROUND_JOB_WORKER_SECRET="?.{30,}' .env ||
  die "BACKGROUND_JOB_WORKER_SECRET 必须 ≥32 字符，否则长任务 worker 启动即失败"
if grep -Eq '^BACKGROUND_JOB_WORKER_SECRET="?change-this' .env; then
  die "BACKGROUND_JOB_WORKER_SECRET 还是模板值，请换成随机字符串"
fi
if ! grep -Eq '^AI_PROVIDER=openai-compatible' .env; then
  warn "AI_PROVIDER 不是 openai-compatible，AI 相关能力将走 mock 或不可用"
fi

# ---------- 释放内存 ----------
for name in ${BOTS[@]+"${BOTS[@]}"}; do
  if docker ps --format '{{.Names}}' | grep -qx "$name"; then
    docker update --restart=no "$name" >/dev/null
    docker stop "$name" >/dev/null
    info "已停止容器 $name，并把重启策略改为 no（不会自动回弹）"
  else
    warn "容器 $name 不在运行中，跳过"
  fi
done

if ((SWAP_GB > 0)); then
  want_mb=$((SWAP_GB * 1024))
  cur_mb=0
  if [[ -f /swapfile ]]; then
    cur_mb=$(($(stat -c %s /swapfile 2>/dev/null || echo 0) / 1024 / 1024))
  fi
  if ((cur_mb >= want_mb)); then
    info "swap 已有 ${cur_mb}MB，满足 ${SWAP_GB}G 目标，保持不变"
  else
    if swapon --show=NAME --noheadings 2>/dev/null | grep -qx '/swapfile'; then
      info "现有 swap ${cur_mb}MB（占用 $(free -h | awk '/^Swap:/{print $3}')），先关闭再重建为 ${SWAP_GB}G"
      swapoff /swapfile
    fi
    rm -f /swapfile
    if ! fallocate -l "${want_mb}M" /swapfile 2>/dev/null; then
      dd if=/dev/zero of=/swapfile bs=1M count="$want_mb" status=none
    fi
    chmod 600 /swapfile
    mkswap /swapfile >/dev/null
    swapon /swapfile
    grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >>/etc/fstab
    info "swap 已重建：$(free -h | awk '/^Swap:/{print $2}')"
  fi
fi

info "当前内存："
free -h

# ---------- 镜像 ----------
if ((BUILD)); then
  warn "在服务器本地构建，预计占用 2.5~3GB 内存，构建期间不要同时跑其他重任务"
  AVAIL_MB=$(free -m | awk '/^Mem:/{print $7}')
  SWAP_MB=$(free -m | awk '/^Swap:/{print $4}')
  if ((AVAIL_MB + SWAP_MB < 2600)); then
    warn "可用内存+空闲 swap 仅 $((AVAIL_MB + SWAP_MB))MB，构建很可能被 OOM 杀掉"
    warn "建议改用本机构建后 docker save / docker load"
  fi
  docker compose build web
elif ! docker image inspect zhixue-app:latest >/dev/null 2>&1; then
  die "本地没有 zhixue-app:latest 镜像：要么加 --build，要么先 docker load -i 导入"
fi

# ---------- 启动 ----------
SERVICES=(db migrate web background-worker)
if ((WITH_JUDGE)); then
  SERVICES+=(judge-worker)
fi
info "启动服务：${SERVICES[*]}"
docker compose up -d "${SERVICES[@]}"

if ((WITH_JUDGE)) && ! grep -Eq '^SANDBOX_EXECUTOR_URL=.+' .env; then
  warn "SANDBOX_EXECUTOR_URL 为空，判题 worker 会持续拿不到可执行结果，建议先不要 --with-judge"
fi

# ---------- 健康检查 ----------
if ((WAIT)); then
  info "等待 Web 健康检查（最多 150 秒）..."
  ok=0
  for _ in $(seq 1 50); do
    if curl -fsS --max-time 3 http://127.0.0.1:3000/api/health >/dev/null 2>&1; then
      ok=1
      break
    fi
    sleep 3
  done
  if ((ok)); then
    info "Web 已就绪：http://127.0.0.1:3000/api/health"
  else
    warn "健康检查未通过，查看日志：docker compose logs --tail=100 web"
    docker compose ps
    exit 1
  fi
fi

docker compose ps
info "完成。常用命令："
printf '  日志   docker compose logs -f web background-worker\n'
printf '  状态   docker compose ps\n'
printf '  停止   bash deploy/cloud/server-up.sh --down\n'
printf '  首管   docker compose run --rm --entrypoint npx web tsx prisma/bootstrap-super-admin.ts\n'
