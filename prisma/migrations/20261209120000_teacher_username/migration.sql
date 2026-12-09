-- 已有教师继续使用工号登录；新注册教师可设置独立账号。
ALTER TABLE "User" ADD COLUMN "username" VARCHAR(50);
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");
