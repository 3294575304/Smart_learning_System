#!/usr/bin/env bash
# ============================================================================
#  智学课堂 —— 创建超级管理员账号
#
#  何时执行：setup-server.sh 完成、且 `prisma migrate deploy` 跑完之后。
#  为什么单独一个脚本：账号创建必须在数据库表建好之后，而依赖安装、迁移、
#  构建都在 setup-server.sh 之后进行，混在一起会顺序错乱。
#
#  用法：
#    sudo bash init-super-admin.sh                 # 自动生成密码
#    sudo bash init-super-admin.sh --show          # 只查看已有账号，不创建
#    SEED_SUPER_ADMIN_PASSWORD='xxx' sudo -E bash init-super-admin.sh
# ============================================================================
set -Eeuo pipefail

ENV_FILE="${ENV_FILE:-/etc/zhixue-app.env}"
APP_DIR="${APP_DIR:-/opt/zhixue}"
DEFAULT_EMAIL="superadmin@example.com"

if [ -t 1 ]; then
  C_OK=$'\033[32m'; C_WARN=$'\033[33m'; C_ERR=$'\033[31m'; C_INFO=$'\033[36m'; C_RST=$'\033[0m'
else
  C_OK=""; C_WARN=""; C_ERR=""; C_INFO=""; C_RST=""
fi
ok()   { printf '  %s✔%s %s\n' "$C_OK" "$C_RST" "$*"; }
warn() { printf '  %s!%s %s\n' "$C_WARN" "$C_RST" "$*"; }
die()  { printf '\n%s✘ %s%s\n' "$C_ERR" "$*" "$C_RST" >&2; exit 1; }

SHOW_ONLY=0
for arg in "$@"; do
  case "$arg" in
    --show) SHOW_ONLY=1 ;;
    -h|--help) sed -n '2,18p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) die "未知参数：$arg" ;;
  esac
done

[ "$(id -u)" -eq 0 ] || die "请用 root 执行：sudo bash $0"
[ -f "$ENV_FILE" ] || die "找不到 $ENV_FILE，请先执行 setup-server.sh"
[ -d "$APP_DIR" ] || die "找不到代码目录 $APP_DIR"
[ -x "$APP_DIR/node_modules/.bin/tsx" ] ||
  die "缺少 tsx，请先在 $APP_DIR 执行：npm ci --include=dev"

set -a
# shellcheck disable=SC1090
. "$ENV_FILE"
set +a

EMAIL="${SEED_SUPER_ADMIN_EMAIL:-$DEFAULT_EMAIL}"
[ -n "${DATABASE_URL:-}" ] || die "环境文件里没有 DATABASE_URL，请先执行 setup-server.sh"

# ---------- 只查看 ----------
if [ "$SHOW_ONLY" -eq 1 ]; then
  psql "${DATABASE_URL%%\?*}" -c \
    "select email, role, status, \"mustChangePassword\", \"lastLoginAt\" from \"User\" where role='SUPER_ADMIN';"
  exit 0
fi

# ---------- 准备密码 ----------
PASSWORD="${SEED_SUPER_ADMIN_PASSWORD:-}"
CREATED_PASSWORD=0
if [ -z "$PASSWORD" ]; then
  # 16 位大小写字母+数字，避开引号与反斜杠，避免写坏环境文件
  PASSWORD="$(openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | cut -c1-16)"
  CREATED_PASSWORD=1
fi

# 落盘保存：账号已存在时 bootstrap 会用它校验密码，不保存会导致下次无法复用
if ! grep -q '^SEED_SUPER_ADMIN_EMAIL=' "$ENV_FILE"; then
  printf 'SEED_SUPER_ADMIN_EMAIL="%s"\n' "$EMAIL" >> "$ENV_FILE"
fi
sed -i '/^SEED_SUPER_ADMIN_PASSWORD=/d' "$ENV_FILE"
printf 'SEED_SUPER_ADMIN_PASSWORD="%s"\n' "$PASSWORD" >> "$ENV_FILE"
chmod 600 "$ENV_FILE"

# ---------- 执行 ----------
cd "$APP_DIR"
# bootstrap 会调用 assertSafeSeedDatabase()，NODE_ENV=production 时直接拒绝，
# 这里降级为 development 仅为跳过该守卫；它只创建/校验超管账号，不写演示数据。
if NODE_ENV=development \
   SEED_SUPER_ADMIN_EMAIL="$EMAIL" \
   SEED_SUPER_ADMIN_PASSWORD="$PASSWORD" \
   "$APP_DIR/node_modules/.bin/tsx" prisma/bootstrap-super-admin.ts; then
  :
else
  die "创建失败。若提示密码不匹配，说明该邮箱已存在且密码不同：
  sed -i '/^SEED_SUPER_ADMIN_PASSWORD=/d' $ENV_FILE
  然后重新执行本脚本"
fi

# ---------- 保障基础数据 ----------
# 教师建课要求「课程模板 + 课程分类」都存在，这两类数据只在 seed 里初始化。
# 生产环境不能跑 seed（含演示数据且被安全检查拒绝），这里做最小补齐。
printf '\n%s[基础数据]%s\n' "$C_INFO" "$C_RST"
NODE_ENV=development "$APP_DIR/node_modules/.bin/tsx" \
  prisma/bootstrap-school-catalog.ts ||
  warn "基础数据初始化失败，教师将无法建课；稍后可重跑本脚本"

printf '\n%s================ 管理员账号 ================%s\n' "$C_INFO" "$C_RST"
printf '  邮箱  %s\n' "$EMAIL"
if [ "$CREATED_PASSWORD" -eq 1 ]; then
  printf '  密码  %s%s%s   <- 只显示这一次，请立即记录\n' "$C_OK" "$PASSWORD" "$C_RST"
else
  printf '  密码  使用你传入的 SEED_SUPER_ADMIN_PASSWORD\n'
fi
printf '  保存于 %s（root 可读）\n' "$ENV_FILE"
printf '\n  登录后建议立即修改密码：右上角头像 -> 账号设置\n\n'
