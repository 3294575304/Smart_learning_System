#!/usr/bin/env bash
# ============================================================================
#  智学课堂 —— Linux 服务器环境一键准备脚本
#  适用：Ubuntu 22.04 / 24.04，x86_64 或 arm64，2 核 4G 起步
#  作用：装 Node.js 20 + PostgreSQL + 报告排版用的 Python 依赖，补 swap，
#        建库建账号，写环境变量文件（含 AI 配置），生成 web / worker 的
#        systemd 服务
#
#  用法：
#    sudo bash setup-server.sh              # 全自动
#    sudo bash setup-server.sh --help       # 查看参数
#
#  AI 配置来源（按优先级）：
#    1. 本文件同目录的 .env         <- 推荐，放一次就不用再管
#    2. 执行前 export 的环境变量
#    3. /etc/zhixue-app.env 里已有的值
#
#  .env 内容示例（已被 .gitignore 忽略，不会进仓库）：
#    AI_BASE_URL="https://api.deepseek.com/v1"
#    AI_MODEL="deepseek-v4-flash"
#    AI_API_KEY="sk-..."
#
#  说明：
#    - 可重复执行，不会重置已有数据；每次会重新生成数据库密码并覆盖
#      /etc/zhixue-app.env，保证密码与账号始终一致
#    - 已有的 AI 配置会被保留，不会被重跑覆盖
#    - 全程非交互，不会弹出 needrestart 之类的对话框
# ============================================================================
set -Eeuo pipefail

NODE_VERSION="20.19.5"
NODE_MIRRORS=(
  "https://npmmirror.com/mirrors/node"
  "https://nodejs.org/dist"
)
DB_NAME="zhixue_classroom"
DB_USER="zhixue_app"
ENV_FILE="/etc/zhixue-app.env"
APP_DIR="${APP_DIR:-/opt/zhixue}"
LOG_DIR="/var/log"
SWAP_FILE="/swapfile"
# 4G 内存机器上构建峰值约 3.5G，2G swap 偏紧，按已验证的 4G 来
SWAP_SIZE_MB=4096
FORCE_NODE=0
SKIP_SWAP=0

# ---------- 输出 ----------
if [ -t 1 ]; then
  C_INFO=$'\033[36m'; C_OK=$'\033[32m'; C_WARN=$'\033[33m'; C_ERR=$'\033[31m'; C_RST=$'\033[0m'
else
  C_INFO=""; C_OK=""; C_WARN=""; C_ERR=""; C_RST=""
fi
step() { printf '\n%s==> %s%s\n' "$C_INFO" "$*" "$C_RST"; }
log()  { printf '    %s\n' "$*"; }
ok()   { printf '    %s✔%s %s\n' "$C_OK" "$C_RST" "$*"; }
warn() { printf '    %s!%s %s\n' "$C_WARN" "$C_RST" "$*"; }
die()  { printf '\n%s✘ %s%s\n' "$C_ERR" "$*" "$C_RST" >&2; exit 1; }

# 返回第一个存在的文件路径；都不存在时输出空（不报错）。
# 必须在第 1 步探测报告字体之前定义，否则 set -e 会因 command not found 中断。
first_existing() {
  local candidate
  for candidate in "$@"; do
    [ -n "$candidate" ] && [ -f "$candidate" ] && { printf '%s' "$candidate"; return 0; }
  done
  return 0
}

usage() {
  sed -n '2,/^$/p' "$0" | sed 's/^# \{0,1\}//'
  exit 0
}

for arg in "$@"; do
  case "$arg" in
    -h|--help) usage ;;
    --force-node) FORCE_NODE=1 ;;
    --skip-swap) SKIP_SWAP=1 ;;
    *) die "未知参数：$arg（用 --help 查看用法）" ;;
  esac
done

# ---------- 读取同目录部署参数 ----------
# AI key 这类敏感值放在本文件同目录的 .env 里，随代码包一起上传即可，
# 不用每次 export，也不用改动脚本本身。
# `.env` 命中 .gitignore 的规则（任意层级的 .env 都被忽略），不会进仓库。
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEPLOY_ENV_FILE="${SCRIPT_DIR}/.env"
if [ -f "$DEPLOY_ENV_FILE" ]; then
  set -a
  # shellcheck disable=SC1090
  . "$DEPLOY_ENV_FILE"
  set +a
fi

# ---------- 前置检查 ----------
[ "$(id -u)" -eq 0 ] || die "请用 root 执行：sudo bash $0"

export DEBIAN_FRONTEND=noninteractive
export NEEDRESTART_MODE=l          # a=自动重启 d=只列清单 —— l 只列清单不弹框
export APT_LISTCHANGES_FRONTEND=none

if [ -r /etc/os-release ]; then
  . /etc/os-release
  log "系统：${PRETTY_NAME:-unknown}"
  case "${ID:-}" in
    ubuntu|debian) ;;
    *) warn "未在 Ubuntu/Debian 上验证，继续执行但可能失败" ;;
  esac
fi

mem_mb=$(awk '/MemTotal/{printf "%d", $2/1024}' /proc/meminfo)
disk_avail_mb=$(df -Pm / | awk 'NR==2{print $4}')
log "内存：${mem_mb} MB    根分区可用：${disk_avail_mb} MB"
[ "$disk_avail_mb" -ge 8000 ] || warn "根分区剩余不足 8 GB，构建可能中途写满"

# ---------- 1/8 系统依赖 ----------
step "1/8 安装系统依赖"
apt-get update -qq -o DPkg::Lock::Timeout=120
apt-get install -y -qq --no-install-recommends -o DPkg::Lock::Timeout=120 \
  curl ca-certificates xz-utils git openssl tar unzip \
  postgresql postgresql-contrib >/dev/null
ok "git / curl / openssl / postgresql 就绪"

# 教学质量报告要把 DOCX 排出来，走 services/quality-reports/docx-generator.py，
# 依赖 python-docx / Pillow / lxml。缺任何一个，报告生成都会直接失败。
#
# 注意：代码里候选项写的是 `python`，而 Ubuntu 只有 `python3`，所以必须装
# python-is-python3 建立软链，否则 execFile 直接 ENOENT，报
# QUALITY_REPORT_PYTHON_UNAVAILABLE。环境变量 QUALITY_REPORT_PYTHON 是更稳的
# 兜底，两处都要有。
apt-get install -y -qq --no-install-recommends -o DPkg::Lock::Timeout=120 \
  python3 python3-pil python3-lxml python3-docx python-is-python3 >/dev/null 2>&1 || true

if python3 -c "import docx, PIL, lxml" >/dev/null 2>&1; then
  ok "Python 报告依赖就绪（$(python3 -V 2>&1)）"
else
  warn "apt 提供的 Python 包不完整，改用 pip 安装"
  apt-get install -y -qq --no-install-recommends python3-pip >/dev/null 2>&1 || true
  pip3 install -q python-docx Pillow lxml >/dev/null 2>&1 ||
    pip3 install -q --break-system-packages python-docx Pillow lxml >/dev/null 2>&1 ||
    true
  python3 -c "import docx, PIL, lxml" >/dev/null 2>&1 ||
    die "Python 报告依赖安装失败，教学质量报告将无法生成。请手动执行：pip3 install --break-system-packages python-docx Pillow lxml"
  ok "Python 报告依赖就绪（pip 安装）"
fi

# `python` 是代码实际调用的命令名，缺了它依赖装得再全也没用
if ! command -v python >/dev/null 2>&1; then
  ln -sf "$(command -v python3)" /usr/local/bin/python &&
    ok "已建立 python -> python3 软链" ||
    warn "无法创建 python 软链，将依赖 QUALITY_REPORT_PYTHON 环境变量"
fi
python -c "import docx, PIL, lxml" >/dev/null 2>&1 &&
  ok "python 命令可直接调用报告依赖" ||
  warn "python 命令无法导入报告依赖，请检查是否装到了其他解释器"

# 报告里的分布图、达成度图由 docx-generator.py 用 Pillow 现场绘制，必须有可渲染
# 中文的字体文件。Ubuntu 默认不带宋体，缺字体时绘图阶段直接抛
# QUALITY_REPORT_TEMPLATE_FONT_UNAVAILABLE，报告会卡在 40% 反复重试。
apt-get install -y -qq --no-install-recommends -o DPkg::Lock::Timeout=120 \
  fonts-wqy-zenhei fonts-liberation >/dev/null 2>&1 || true

CJK_FONT="$(first_existing \
  /usr/share/fonts/truetype/wqy/wqy-zenhei.ttc \
  /usr/share/fonts/truetype/wqy/wqy-microhei.ttc \
  /usr/share/fonts/truetype/arphic/uming.ttc \
  /usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc \
  /usr/share/fonts/truetype/msttcorefonts/simsun.ttc)"
LATIN_FONT="$(first_existing \
  /usr/share/fonts/truetype/liberation/LiberationSerif-Regular.ttf \
  /usr/share/fonts/truetype/msttcorefonts/Times_New_Roman.ttf \
  /usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf)"
LATIN_BOLD_FONT="$(first_existing \
  /usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf \
  /usr/share/fonts/truetype/msttcorefonts/Times_New_Roman_Bold.ttf \
  /usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf)"
if [ -n "$CJK_FONT" ]; then
  ok "报告图表字体就绪（中文 $CJK_FONT）"
else
  warn "未找到中文字体，报告图表中文会退化为方块；可执行 apt install fonts-wqy-zenhei 补装"
fi

# ---------- 2/7 Node.js ----------
step "2/8 检查 Node.js"
node_ok() {
  command -v node >/dev/null 2>&1 || return 1
  local v
  v=$(node -v 2>/dev/null | sed 's/^v//')
  [ -n "$v" ] || return 1
  # 要求 >= 20.9.0
  [ "$(printf '%s\n20.9.0\n' "$v" | sort -V | head -1)" = "20.9.0" ]
}

if [ "$FORCE_NODE" -eq 0 ] && node_ok; then
  ok "已满足要求，跳过安装（$(node -v)）"
else
  case "$(uname -m)" in
    x86_64)              node_arch="x64" ;;
    aarch64|arm64)       node_arch="arm64" ;;
    *) die "不支持的 CPU 架构：$(uname -m)" ;;
  esac
  tarball="node-v${NODE_VERSION}-linux-${node_arch}.tar.xz"
  tmpdir=$(mktemp -d)
  trap 'rm -rf "$tmpdir"' EXIT

  fetched=0
  for base in "${NODE_MIRRORS[@]}"; do
    log "尝试下载：${base}/v${NODE_VERSION}/${tarball}"
    if curl -fsSL --connect-timeout 15 --retry 2 --retry-delay 2 \
         -o "$tmpdir/$tarball" "$base/v${NODE_VERSION}/${tarball}" 2>/dev/null &&
       curl -fsSL --connect-timeout 15 --retry 2 \
         -o "$tmpdir/SHASUMS256.txt" "$base/v${NODE_VERSION}/SHASUMS256.txt" 2>/dev/null; then
      fetched=1
      break
    fi
    warn "该源不可用，换下一个"
  done
  [ "$fetched" -eq 1 ] || die "所有下载源都失败，请检查服务器出网（入方向）是否正常"

  expected=$(awk -v f="$tarball" '$2==f{print $1}' "$tmpdir/SHASUMS256.txt")
  [ -n "$expected" ] || die "SHASUMS256.txt 中找不到 $tarball"
  actual=$(sha256sum "$tmpdir/$tarball" | awk '{print $1}')
  [ "$expected" = "$actual" ] || die "SHA256 校验失败：期望 $expected，实际 $actual"
  ok "SHA256 校验通过"

  install_dir="/usr/local/lib/node-v${NODE_VERSION}-linux-${node_arch}"
  rm -rf "$install_dir"
  tar -xJf "$tmpdir/$tarball" -C /usr/local/lib
  for b in node npm npx; do
    ln -sfn "$install_dir/bin/$b" "/usr/local/bin/$b"
  done
  hash -r
  node_ok || die "Node 安装后仍不可用，请检查 PATH（/usr/local/bin 应在 /usr/bin 之前）"
  ok "Node 已安装：$(node -v)  npm $(npm -v)"
fi

# ---------- 3/8 swap ----------
step "3/8 检查内存与 swap"
swap_mb=$(awk '/SwapTotal/{printf "%d", $2/1024}' /proc/meminfo)
if [ "$SKIP_SWAP" -eq 1 ]; then
  log "按参数跳过 swap 配置"
elif [ "$mem_mb" -ge 4600 ]; then
  ok "内存 ${mem_mb} MB 充足，无需 swap"
elif [ "$swap_mb" -ge 1024 ]; then
  ok "已有 swap ${swap_mb} MB，跳过"
else
  log "内存不足 4.5 GB，创建 ${SWAP_SIZE_MB} MB swap 作为构建兜底"
  if [ ! -e "$SWAP_FILE" ]; then
    fallocate -l "${SWAP_SIZE_MB}M" "$SWAP_FILE" 2>/dev/null ||
      dd if=/dev/zero of="$SWAP_FILE" bs=1M count="$SWAP_SIZE_MB" status=none
    chmod 600 "$SWAP_FILE"
    mkswap "$SWAP_FILE" >/dev/null
  fi
  swapon "$SWAP_FILE" 2>/dev/null || warn "swapon 失败（可能已挂载）"
  grep -q "^${SWAP_FILE} " /etc/fstab || echo "${SWAP_FILE} none swap sw 0 0" >> /etc/fstab
  ok "swap 已启用：$(awk '/SwapTotal/{printf "%d MB", $2/1024}' /proc/meminfo)"
fi

# ---------- 4/8 PostgreSQL ----------
step "4/8 启动 PostgreSQL"
systemctl enable --now postgresql >/dev/null 2>&1 || service postgresql start >/dev/null 2>&1 || true
ready=0
for _ in $(seq 1 30); do
  if pg_isready -q 2>/dev/null; then ready=1; break; fi
  sleep 1
done
[ "$ready" -eq 1 ] || die "PostgreSQL 启动失败，查看：journalctl -u postgresql -n 50"
ok "PostgreSQL 已运行：$(psql --version | awk '{print $3}')"

# ---------- 5/8 数据库与账号 ----------
step "5/8 创建数据库与账号"
DB_PASSWORD=$(openssl rand -hex 16)

role_exists=$(runuser -u postgres -- psql -tAc \
  "SELECT 1 FROM pg_roles WHERE rolname='${DB_USER}'" 2>/dev/null || true)
if [ "$role_exists" = "1" ]; then
  runuser -u postgres -- psql -q -v ON_ERROR_STOP=1 \
    -c "ALTER ROLE \"${DB_USER}\" WITH LOGIN PASSWORD '${DB_PASSWORD}';" >/dev/null
  ok "账号 ${DB_USER} 已存在，密码已重置"
else
  runuser -u postgres -- psql -q -v ON_ERROR_STOP=1 \
    -c "CREATE ROLE \"${DB_USER}\" WITH LOGIN PASSWORD '${DB_PASSWORD}';" >/dev/null
  ok "账号 ${DB_USER} 已创建"
fi

db_exists=$(runuser -u postgres -- psql -tAc \
  "SELECT 1 FROM pg_database WHERE datname='${DB_NAME}'" 2>/dev/null || true)
if [ "$db_exists" = "1" ]; then
  runuser -u postgres -- psql -q -v ON_ERROR_STOP=1 \
    -c "ALTER DATABASE \"${DB_NAME}\" OWNER TO \"${DB_USER}\";" >/dev/null
  ok "数据库 ${DB_NAME} 已存在，属主已确认"
else
  runuser -u postgres -- createdb -O "$DB_USER" "$DB_NAME"
  ok "数据库 ${DB_NAME} 已创建"
fi
runuser -u postgres -- psql -q -d "$DB_NAME" \
  -c "GRANT ALL ON SCHEMA public TO \"${DB_USER}\";" >/dev/null 2>&1 || true

DATABASE_URL="postgresql://${DB_USER}:${DB_PASSWORD}@127.0.0.1:5432/${DB_NAME}?schema=public&connection_limit=10&connect_timeout=15"

# 连接自检
if PGPASSWORD="$DB_PASSWORD" psql -h 127.0.0.1 -U "$DB_USER" -d "$DB_NAME" -tAc 'SELECT 1' >/dev/null 2>&1; then
  ok "TCP 密码认证自检通过"
else
  die "数据库连接自检失败。排查：pg_hba.conf 的 host 行是否 scram-sha-256 / md5"
fi

# ---------- 6/8 环境变量文件 ----------
step "6/8 写入环境变量"

# 读取环境文件里已有的值，保证重跑脚本时不会覆盖已配置好的 AI key
prev() {
  local key="$1"
  [ -f "$ENV_FILE" ] || return 0
  sed -n "s/^${key}=\"\?\([^\"]*\)\"\?\$/\1/p" "$ENV_FILE" | head -1 || true
}

WORKER_SECRET=""
if [ -f "$ENV_FILE" ]; then
  WORKER_SECRET=$(sed -n 's/^BACKGROUND_JOB_WORKER_SECRET="\{0,1\}\([0-9a-fA-F]\{32,\}\)"\{0,1\}$/\1/p' "$ENV_FILE" | head -1)
fi
[ -n "$WORKER_SECRET" ] || WORKER_SECRET=$(openssl rand -hex 32)

# 本脚本默认是「公网 IP + 明文 HTTP 直连」，此时会话 Cookie 必须不带 Secure，
# 否则浏览器会静默丢弃，表现为验证码永远校验失败、登录后立刻掉线。
# 若该机已接入 HTTPS，重跑脚本会保留你手动改成的 true。
COOKIE_SECURE=""
if [ -f "$ENV_FILE" ]; then
  COOKIE_SECURE=$(sed -n 's/^COOKIE_SECURE="\{0,1\}\([a-zA-Z0-9]*\)"\{0,1\}$/\1/p' "$ENV_FILE" | head -1)
fi
[ -n "$COOKIE_SECURE" ] || COOKIE_SECURE="false"

# ---------- AI 配置 ----------
# 没有 AI_API_KEY 也不会报错：services/ai/gateway.ts 会捕获配置异常，
# AI 相关功能自动降级为规则计算，教学质量报告仍能生成，只是正文字段
# 使用模板化描述。
# 优先取外部 export 的值，其次保留文件里已有的值，都没有则为空。
AI_PROVIDER="${AI_PROVIDER:-$(prev AI_PROVIDER)}"
[ -n "$AI_PROVIDER" ] || AI_PROVIDER="openai-compatible"
AI_API_TYPE="${AI_API_TYPE:-$(prev AI_API_TYPE)}"
[ -n "$AI_API_TYPE" ] || AI_API_TYPE="chat-completions"
AI_BASE_URL="${AI_BASE_URL:-$(prev AI_BASE_URL)}"
AI_MODEL="${AI_MODEL:-$(prev AI_MODEL)}"
AI_API_KEY="${AI_API_KEY:-$(prev AI_API_KEY)}"
AI_THINKING_MODE="${AI_THINKING_MODE:-$(prev AI_THINKING_MODE)}"

# 生产环境缺这个会给学情分析抛错，必须保证非空
AI_PSEUDONYM_SALT="${AI_PSEUDONYM_SALT:-$(prev AI_PSEUDONYM_SALT)}"
[ -n "$AI_PSEUDONYM_SALT" ] || AI_PSEUDONYM_SALT=$(openssl rand -hex 16)

# 默认 8000ms 对真实 LLM 太短，正常响应也会被判超时
AI_TIMEOUT_MS="${AI_TIMEOUT_MS:-$(prev AI_TIMEOUT_MS)}"
[ -n "$AI_TIMEOUT_MS" ] || AI_TIMEOUT_MS=30000
SYLLABUS_AI_TIMEOUT_MS="${SYLLABUS_AI_TIMEOUT_MS:-$(prev SYLLABUS_AI_TIMEOUT_MS)}"
[ -n "$SYLLABUS_AI_TIMEOUT_MS" ] || SYLLABUS_AI_TIMEOUT_MS=300000
# 大纲解析输出很长，项目 .env 里设的是 16384；留空则用代码默认的 32768
SYLLABUS_AI_MAX_COMPLETION_TOKENS="${SYLLABUS_AI_MAX_COMPLETION_TOKENS:-$(prev SYLLABUS_AI_MAX_COMPLETION_TOKENS)}"
KNOWLEDGE_GRAPH_AI_TIMEOUT_MS="${KNOWLEDGE_GRAPH_AI_TIMEOUT_MS:-$(prev KNOWLEDGE_GRAPH_AI_TIMEOUT_MS)}"
[ -n "$KNOWLEDGE_GRAPH_AI_TIMEOUT_MS" ] || KNOWLEDGE_GRAPH_AI_TIMEOUT_MS=180000
QUALITY_REPORT_AI_TIMEOUT_MS="${QUALITY_REPORT_AI_TIMEOUT_MS:-$(prev QUALITY_REPORT_AI_TIMEOUT_MS)}"
[ -n "$QUALITY_REPORT_AI_TIMEOUT_MS" ] || QUALITY_REPORT_AI_TIMEOUT_MS=120000

AI_QUOTA_MODE="${AI_QUOTA_MODE:-$(prev AI_QUOTA_MODE)}"
[ -n "$AI_QUOTA_MODE" ] || AI_QUOTA_MODE="shadow"
AI_EXTERNAL_CALLS_DISABLED="${AI_EXTERNAL_CALLS_DISABLED:-$(prev AI_EXTERNAL_CALLS_DISABLED)}"
[ -n "$AI_EXTERNAL_CALLS_DISABLED" ] || AI_EXTERNAL_CALLS_DISABLED="false"
AI_PILOT_EXTERNAL_CALLS_DISABLED="${AI_PILOT_EXTERNAL_CALLS_DISABLED:-$(prev AI_PILOT_EXTERNAL_CALLS_DISABLED)}"
[ -n "$AI_PILOT_EXTERNAL_CALLS_DISABLED" ] || AI_PILOT_EXTERNAL_CALLS_DISABLED="false"

# 预先解析出 python3 的绝对路径，写进环境文件供报告脚本调用
QUALITY_REPORT_PYTHON="${QUALITY_REPORT_PYTHON:-$(prev QUALITY_REPORT_PYTHON)}"
if [ -z "$QUALITY_REPORT_PYTHON" ] || [ ! -x "$QUALITY_REPORT_PYTHON" ]; then
  QUALITY_REPORT_PYTHON="$(command -v python3 || true)"
fi
[ -n "$QUALITY_REPORT_PYTHON" ] ||
  die "找不到 python3，教学质量报告无法生成"

# 报告图表字体：留空时 docx-generator.py 会自己探测系统字体，显式写死更稳
QUALITY_REPORT_CJK_FONT_PATH="${QUALITY_REPORT_CJK_FONT_PATH:-$(prev QUALITY_REPORT_CJK_FONT_PATH)}"
[ -n "$QUALITY_REPORT_CJK_FONT_PATH" ] || QUALITY_REPORT_CJK_FONT_PATH="$CJK_FONT"
QUALITY_REPORT_LATIN_FONT_PATH="${QUALITY_REPORT_LATIN_FONT_PATH:-$(prev QUALITY_REPORT_LATIN_FONT_PATH)}"
[ -n "$QUALITY_REPORT_LATIN_FONT_PATH" ] || QUALITY_REPORT_LATIN_FONT_PATH="$LATIN_FONT"
QUALITY_REPORT_LATIN_BOLD_FONT_PATH="${QUALITY_REPORT_LATIN_BOLD_FONT_PATH:-$(prev QUALITY_REPORT_LATIN_BOLD_FONT_PATH)}"
[ -n "$QUALITY_REPORT_LATIN_BOLD_FONT_PATH" ] || QUALITY_REPORT_LATIN_BOLD_FONT_PATH="$LATIN_BOLD_FONT"

umask 077
cat > "$ENV_FILE" <<EOF
DATABASE_URL="${DATABASE_URL}"
BACKGROUND_JOB_WORKER_SECRET="${WORKER_SECRET}"
NODE_ENV="production"
COOKIE_SECURE="${COOKIE_SECURE}"
TZ="Asia/Shanghai"

# ---- AI 增强（留空 AI_API_KEY 即自动降级，不影响报告与成绩计算） ----
AI_PROVIDER="${AI_PROVIDER}"
AI_API_TYPE="${AI_API_TYPE}"
AI_BASE_URL="${AI_BASE_URL}"
AI_MODEL="${AI_MODEL}"
AI_API_KEY="${AI_API_KEY}"
AI_THINKING_MODE="${AI_THINKING_MODE}"
AI_PSEUDONYM_SALT="${AI_PSEUDONYM_SALT}"
AI_TIMEOUT_MS="${AI_TIMEOUT_MS}"
SYLLABUS_AI_TIMEOUT_MS="${SYLLABUS_AI_TIMEOUT_MS}"
SYLLABUS_AI_MAX_COMPLETION_TOKENS="${SYLLABUS_AI_MAX_COMPLETION_TOKENS}"
KNOWLEDGE_GRAPH_AI_TIMEOUT_MS="${KNOWLEDGE_GRAPH_AI_TIMEOUT_MS}"
QUALITY_REPORT_AI_TIMEOUT_MS="${QUALITY_REPORT_AI_TIMEOUT_MS}"
AI_QUOTA_MODE="${AI_QUOTA_MODE}"
AI_EXTERNAL_CALLS_DISABLED="${AI_EXTERNAL_CALLS_DISABLED}"
AI_PILOT_EXTERNAL_CALLS_DISABLED="${AI_PILOT_EXTERNAL_CALLS_DISABLED}"

# 报告生成实际调用的解释器。代码默认回退到 `python`，这里显式写成绝对路径，
# 避免 PATH 差异导致 ENOENT。
QUALITY_REPORT_PYTHON="${QUALITY_REPORT_PYTHON}"

# 报告图表字体（Pillow 绘制用）。留空则由 docx-generator.py 自动探测系统字体，
# 但显式写死可避免服务器换了发行版后找不到字体、报告卡在 40% 重试。
QUALITY_REPORT_CJK_FONT_PATH="${QUALITY_REPORT_CJK_FONT_PATH}"
QUALITY_REPORT_LATIN_FONT_PATH="${QUALITY_REPORT_LATIN_FONT_PATH}"
QUALITY_REPORT_LATIN_BOLD_FONT_PATH="${QUALITY_REPORT_LATIN_BOLD_FONT_PATH}"
EOF
chmod 600 "$ENV_FILE"
ok "已写入 $ENV_FILE（权限 600）"

if [ -z "$AI_API_KEY" ]; then
  warn "未配置 AI_API_KEY：AI 增强会自动降级，教学质量报告仍可生成（正文为模板化描述）"
  warn "启用方式：编辑 ${ENV_FILE} 填入 AI_API_KEY，再重启 zhixue-web 和 zhixue-worker"
elif [ -z "$AI_BASE_URL" ] || [ -z "$AI_MODEL" ]; then
  warn "已填 AI_API_KEY，但 AI_BASE_URL 或 AI_MODEL 为空，AI 调用会失败并降级"
else
  ok "AI 已配置：${AI_MODEL} @ ${AI_BASE_URL}"
fi

# ---------- 7/8 npm 镜像 ----------
step "7/8 配置 npm 镜像"
REGISTRY="https://registry.npmmirror.com/"

# npm 的全局配置文件位置跟着 node 的安装前缀走，写死路径会失效，直接问 npm
globalconfig="$(npm config get globalconfig 2>/dev/null | tr -d '\r' || true)"
case "$globalconfig" in
  ""|*null*|*undefined*) globalconfig="/usr/local/etc/npmrc" ;;
esac
mkdir -p "$(dirname "$globalconfig")"

write_npmrc() {
  cat > "$globalconfig" <<EOF
registry=${REGISTRY}
fund=false
audit=false
fetch-retries=3
fetch-timeout=120000
strict-ssl=true
EOF
}
write_npmrc

registry_now() { npm config get registry 2>/dev/null | tr -d '\r'; }
current="$(registry_now || true)"
if ! printf '%s' "$current" | grep -q "npmmirror"; then
  # 文件方式未生效时，退回 npm 自己的命令写配置
  npm config set registry "$REGISTRY" --location=global >/dev/null 2>&1 || true
  npm config set fund false --location=global >/dev/null 2>&1 || true
  npm config set audit false --location=global >/dev/null 2>&1 || true
  current="$(registry_now || true)"
fi

if printf '%s' "$current" | grep -q "npmmirror"; then
  ok "registry = ${current}"
else
  warn "镜像未生效，当前仍是 ${current:-空}"
  warn "请在安装依赖前手动执行：npm config set registry ${REGISTRY} --location=global"
fi
log "配置文件：${globalconfig}"

# ---------- 8/8 systemd 服务 ----------
step "8/8 生成 systemd 服务"
NODE_BIN="$(command -v node)"
[ -n "$NODE_BIN" ] || die "找不到 node，无法生成 systemd 服务"
mkdir -p "$LOG_DIR"

cat > /etc/systemd/system/zhixue-web.service <<EOF
[Unit]
Description=Zhixue Classroom Web (Next.js)
After=network-online.target postgresql.service
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=${APP_DIR}
EnvironmentFile=${ENV_FILE}
ExecStart=${NODE_BIN} ${APP_DIR}/node_modules/next/dist/bin/next start -p 3000
Restart=always
RestartSec=5
KillSignal=SIGTERM
TimeoutStopSec=20
StandardOutput=append:${LOG_DIR}/zhixue-web.log
StandardError=append:${LOG_DIR}/zhixue-web.log

[Install]
WantedBy=multi-user.target
EOF

# 大纲解析、知识图谱、质量报告、AI 出题全部由这个进程执行。
# 不起它，这些功能会一直停在「排队中」。
cat > /etc/systemd/system/zhixue-worker.service <<EOF
[Unit]
Description=Zhixue Classroom Background Worker (syllabus / graph / report / AI)
After=network-online.target postgresql.service
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=${APP_DIR}
EnvironmentFile=${ENV_FILE}
ExecStart=${NODE_BIN} --conditions=react-server ${APP_DIR}/.data/background-worker-build/main.js
Restart=always
RestartSec=10
KillSignal=SIGTERM
TimeoutStopSec=30
StandardOutput=append:${LOG_DIR}/zhixue-worker.log
StandardError=append:${LOG_DIR}/zhixue-worker.log

[Install]
WantedBy=multi-user.target
EOF

chmod 644 /etc/systemd/system/zhixue-web.service /etc/systemd/system/zhixue-worker.service
systemctl daemon-reload
ok "已生成 zhixue-web.service / zhixue-worker.service"

# 只有构建产物存在时才真正启动，否则 systemd 会陷入「启动即失败」的循环重启
systemctl enable zhixue-web >/dev/null 2>&1 || true
if [ -f "${APP_DIR}/.next/BUILD_ID" ]; then
  systemctl restart zhixue-web && ok "zhixue-web 已启动（:3000）" ||
    warn "zhixue-web 启动失败，查看：journalctl -u zhixue-web -n 50"
else
  warn "尚未构建（缺 ${APP_DIR}/.next/BUILD_ID），已设置开机自启，构建后执行：systemctl start zhixue-web"
fi

systemctl enable zhixue-worker >/dev/null 2>&1 || true
if [ -f "${APP_DIR}/.data/background-worker-build/main.js" ]; then
  systemctl restart zhixue-worker && ok "zhixue-worker 已启动" ||
    warn "zhixue-worker 启动失败，查看：journalctl -u zhixue-worker -n 50"
else
  warn "尚未构建 worker，构建后执行：systemctl start zhixue-worker"
fi

# ---------- 完成 ----------
cat <<EOF

${C_OK}================ 环境准备完成 ================${C_RST}
Node.js        $(node -v)
npm            $(npm -v)
PostgreSQL     $(psql --version | awk '{print $3}')
Python         $(python3 -V 2>&1)
内存/交换      $(awk '/MemTotal/{printf "%d MB", $2/1024}' /proc/meminfo) / $(awk '/SwapTotal/{printf "%d MB", $2/1024}' /proc/meminfo)
数据库         ${DB_NAME}
数据库账号     ${DB_USER}
数据库密码     ${DB_PASSWORD}
环境变量文件   ${ENV_FILE}
AI 模型        ${AI_MODEL:-未配置（自动降级为规则计算）}
常驻服务       zhixue-web (:3000) / zhixue-worker

下一步（代码放在 ${APP_DIR}）：

  # 1) 装依赖：必须在载入环境变量之前执行，且显式带 --include=dev
  #    （环境文件里有 NODE_ENV=production，一旦载入，npm 会跳过所有开发依赖）
  cd ${APP_DIR} && npm ci --include=dev --no-audit --no-fund

  # 2) 载入环境变量，生成 Prisma 客户端 + 建表
  cd ${APP_DIR} && set -a && . ${ENV_FILE} && set +a && npx prisma generate && npx prisma migrate deploy

  # 3) 构建（2 核 4G 约 8-15 分钟）
  #    必须带 --max-old-space-size，否则 next build 会 heap out of memory
  cd ${APP_DIR} && set -a && . ${ENV_FILE} && set +a \\
    && NODE_OPTIONS=--max-old-space-size=3072 npm run build \\
    && npm run build:background-worker

  # 4) 创建超级管理员（新库必须有这一步，否则没有账号能登录）
  #    必须在 migrate deploy 之后执行
  cd ${APP_DIR} && bash deploy/linux-server/init-super-admin.sh   # 需 root
  #    查看已有账号：sudo bash deploy/linux-server/init-super-admin.sh --show

  # 5) 启动（systemd 常驻，断线、重启都不影响）
  systemctl restart zhixue-web zhixue-worker
  systemctl status zhixue-web zhixue-worker --no-pager

  # 6) 排查用日志
  #    tail -f ${LOG_DIR}/zhixue-web.log
  #    tail -f ${LOG_DIR}/zhixue-worker.log

EOF
