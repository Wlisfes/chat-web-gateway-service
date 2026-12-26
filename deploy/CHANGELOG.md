# 部署变更记录

## 2026-12-26：kkFileView 升级到 4.4.0（LuckySheet 预览 xlsx）

- 影响机器：`chat-home-server`。
- 变更内容：容器镜像由 `keking/kkfileview:4.1.0` 换成 `forcemeter/kkfileview:v4.4.0`（官方 Docker Hub 只到 4.1.0，4.3+ 才新增 xlsx 前端解析）。容器名仍为 `chat-web-kkfileview`，端口 `127.0.0.1:8012`、网络 `chat-web-infrastructure`、内存 1.5G/CPU 1、`--restart unless-stopped` 与原配置一致；`KK_FILE_DIR` 改为 `/opt/kkFileView-4.4.0/file`。`office.type.web=web`（默认）下 xlsx 走前端 LuckySheet 原生编辑界面，docx/pptx/pdf 仍由服务端 LibreOffice 转换。
- 机器侧操作：`docker stop chat-web-kkfileview && docker rename chat-web-kkfileview chat-web-kkfileview-410-backup` 后以原名称/端口重新 `docker run` 4.4.0；旧容器保留未删用于回滚。同步更新 `RUNBOOK.md` 的版本说明。
- 验证命令：`https://chat-web-kkfileview.lisfes.cn/onlinePreview?url=<Base64(下载地址)>` 返回 title 含「预览」的 LuckySheet 页面（含 `luckysheet.umd.js`），`getCorsFile` 可取到 xlsx。
- 回滚方法：`docker rm -f chat-web-kkfileview && docker rename chat-web-kkfileview-410-backup chat-web-kkfileview && docker start chat-web-kkfileview`（4.1.0 静态表格模式）。

## 2026-12-23：限制容器 CPU 与内存

- 影响机器：`chat-home-server`，Compose 项目 `chat-web-service`。
- 关联版本：仅部署配置变更，业务镜像和 `package.json` 版本不变。
- 变更内容：`deploy/compose.yml` 为 `chat-web-gateway-service` 增加 `mem_limit: 512m`、`memswap_limit: 512m`、`cpus: '0.50'`，限制容器 CPU 和内存峰值，并将交换空间上限与物理内存上限设为一致。
- 机器侧操作：已同步 `/opt/chat-web-gateway-service/compose.yml`，并通过 `docker update` 将相同限制即时应用到运行中的容器，无需重启或重建。
- GitHub Actions 同步：更新 `.github/workflows/deployment-files.b64` 中的 `compose.yml` 快照，确保流水线发布同一组资源限制。
- 验证命令：`docker inspect chat-web-gateway-service` 的 `HostConfig.NanoCpus`、`Memory`、`MemorySwap` 与 Compose 一致；容器健康状态为 `healthy`，`/health/live` 返回 200。
- 回滚方法：删除上述三项资源限制并同步部署目录，执行 `docker compose -f /opt/chat-web-gateway-service/compose.yml up -d --no-deps` 重建容器。

## 2026-12-06：提高号码文件上传入口上限

- 影响机器：`chat-home-server`。
- 变更内容：本机 `web-gateway.conf` 和云端 `chat-web.lisfes.cn` HTTPS server 都设置 `client_max_body_size 100m`。Nginx 默认 1 MB，2.9 MB 的号码文件在进入网关前被返回 413，浏览器因此显示 Network Error。上限与短信服务 Multer 保持一致。
- 机器侧操作：已同步到运行中的 `chat-web-nginx`，并写入云端 `/opt/chat-web-cloud/nginx.conf`，两端均已 reload。无需改 Gateway 镜像或 Nacos。
- 验证命令：上传 2.9 MB 的号码文件不再返回 `413 Request Entity Too Large`。
- 回滚方法：删除该配置并 reload 本机 Nginx；回滚后超过 1 MB 的上传会重新返回 413。

## 2026-12-06：开发态客户门户加入跨域白名单

- 影响机器：`chat-home-server`。
- 变更内容：Nacos `gateway.cors.allowedOrigins` 增加 `http://localhost:5480`。客户门户开发服务从该 Origin 带凭据访问网关，预检没有回 `Access-Control-Allow-Origin` 时，浏览器会把号码文件上传显示成 Network Error。
- 机器侧操作：已写入 `chat-web-gateway-service.yaml` 和 `chat-web-gateway-service-development.yaml`，保留原有 Origin。无需改 Gateway 镜像、端口或路由。
- 验证命令：`Origin: http://localhost:5480` 的 `OPTIONS /api/sms/file/mine/upload` 返回 `Access-Control-Allow-Origin: http://localhost:5480` 和 `Access-Control-Allow-Credentials: true`。
- 回滚方法：从两份 Nacos 白名单删除 `http://localhost:5480`。

## 2026-12-06：修复网关重建后静态入口仍指向旧 IP

- 影响机器：`chat-home-server`。
- 变更内容：`web-gateway.conf` 的静态资源 location 改为通过变量代理 `chat-web-gateway-service:5000`。原先直接使用 upstream 名，Nginx 启动时解析一次；网关容器重建后 worker 继续连接旧 IP，验证码和 Knife4j 带扩展名资源返回 502。同步升级 `@wlisfes/chat-web-base-schema` 到 1.7.51，并补齐其 peer 依赖 `amqplib@2.2.0`。
- 机器侧操作：已同步到运行中的 `chat-web-nginx` 并 reload。无需改 Gateway 镜像、Nacos 或云端 Nginx。
- 验证命令：`curl -sk -o /dev/null -w '%{http_code}\n' 'https://chat-web.lisfes.cn/api/auth/codex/write?inverse=1'` 返回 200，类型为 `image/svg+xml`。
- 回滚方法：恢复本文件旧版本并 reload 本机 Nginx；回滚后需要重启 `chat-web-nginx` 才能清掉缓存的旧 IP。

## 2026-11-10：发布宿主机端口与 Nacos 长轮询超时

- 影响机器：`chat-home-server`。
- 变更内容：Compose 增加 `5000` 宿主机端口映射，与其他服务保持一致；升级 `@wlisfes/chat-web-base-schema` 到 1.7.38，Nacos 配置长轮询客户端超时由 40 秒延长到 180 秒。
- 验证命令：`docker port chat-web-gateway-service` 输出 `5000/tcp -> 0.0.0.0:5000`；容器健康检查通过。
- 回滚方法：恢复上一版本 Compose 并回退到上一镜像。


## 2026-11-08：客户门户加入跨域白名单

- 影响机器：`chat-home-server`。
- 变更内容：生产 Nacos `gateway.cors.allowedOrigins` 增加 `https://web.lisfes.cn`。客户门户验证码和登录请求带凭据访问 `https://chat-web.lisfes.cn`，缺少该 Origin 时浏览器会拦截图片。
- 机器侧操作：已写入 `chat-web-gateway-service.yaml`，保留 `https://chat.lisfes.cn` 与 `http://localhost:4680`。
- 验证命令：带 `Origin: https://web.lisfes.cn` 请求 `/api/auth/codex/write`，响应包含 `Access-Control-Allow-Origin: https://web.lisfes.cn` 和 `Access-Control-Allow-Credentials: true`。
- 回滚方法：从 Nacos 白名单删除 `https://web.lisfes.cn`。

## 2026-11-08：开放 CRM、SRM 客户登录路径

- 影响机器：`chat-home-server`。
- 变更内容：默认公开路径增加 `/api/auth/token/crm/login`、`/api/auth/token/crm/register`、`/api/auth/token/srm/login`。生产 Nacos `gateway.auth.publicPaths` 已显式声明，必须同步追加这三条，否则会覆盖默认值并返回 401。
- 机器侧操作：在 `chat-web-gateway-service.yaml` 的 `publicPaths` 中保留原有路径，并追加上述三条。无需改端口、证书或路由。
- 验证命令：未登录 POST 上述三个路径不应返回网关 401；`GET /health` 仍为 UP。
- 回滚方法：从 Nacos `publicPaths` 删除这三条，并回退 Gateway 镜像。

## 2026-11-03：Garage 管理台增加中英文界面

- 影响机器：`chat-home-server`。Compose 项目 `chat-web-base-developer`，容器 `chat-web-garage-webui`。
- 变更内容：基于 garage-webui 1.1.0 增加页面内中英文切换，并部署到本机。管理台只通过 Docker 网络访问 Garage Admin `3903`，不发布 Admin 端口。本机发布 `127.0.0.1:3909`。本机 Nginx 增加 `chat-web-garage-webui.lisfes.cn` 反代。
- 机器侧操作：镜像为本地构建 `chat-web-garage-webui:i18n`。登录口令保存在 `C:/Users/admin/WorkBuddy/20260801231547/garage/webui-auth.txt`，不写入仓库。已为 `chat-web-garage-webui.lisfes.cn` 签发证书。云端 Nginx 终止 TLS 后转发到 `10.66.0.2:80`，再由本机 Nginx 转到 `chat-web-garage-webui:3909`。备份为 `/opt/chat-web-cloud/nginx.conf.bak-garage-webui`。
- 验证命令：`http://127.0.0.1:3909` 返回管理界面；登录后 `GetClusterHealth` 返回 `healthy`。页面可在中文和 English 之间切换。
- 回滚方法：`docker compose -f C:/Users/admin/WorkBuddy/20260801231547/docker-compose.yml stop garage-webui`，删除本机 `garage-webui.conf` 后 reload Nginx。禁止 `down -v`。

## 2026-11-03：基础设施增加 Garage

- 影响机器：`chat-home-server`。Compose 项目 `chat-web-base-developer`，容器 `chat-web-garage`。
- 变更内容：单节点 Garage v2.5.0 接入 `chat-web-infrastructure`。S3 只发布到 `127.0.0.1:3900` 和 Docker 网络 `chat-web-garage:3900`。本机 Nginx 增加 `chat-web-garage.lisfes.cn` 反代。不经过业务 Gateway，Admin 3903 不发布。
- 机器侧操作：已为 `chat-web-garage.lisfes.cn` 签发证书，云端 Nginx 终止 TLS 后转发到 `10.66.0.2:80`。备份为 `/opt/chat-web-cloud/nginx.conf.bak-garage`。
- 验证命令：`https://chat-web-garage.lisfes.cn/chat-web/healthcheck/public.txt` 的 SigV4 PUT/GET 返回 200；未签名请求返回 Garage 403 XML。
- 回滚方法：`docker compose -f C:/Users/admin/WorkBuddy/20260801231547/docker-compose.yml stop garage`，删除本机 `garage.conf` 后 reload Nginx。禁止 `down -v`。

## 2026-10-12：新增 Task 服务间路由

- 影响机器：`chat-home-server`。
- 变更内容：部署时幂等补齐 `/feign/task` → `chat-web-task-service`（不剥离前缀）；Task 服务不对外暴露，迁移脚本发现 `/api/task` 时直接报错。
- 依赖：`chat-web-task-service` 已在 Nacos 注册。
- 机器侧操作：无。
- 验证命令：公网 `/api/task/health/live` 返回业务 404；Skyline 调用 `/feign/task/cron/column` 正常。
- 回滚方法：在 Gateway Nacos 删除 `feign-task` 路由并回退镜像。

## 2026-10-12：网关移除 Account 路由，调用方切换到 Skyline/Auth

- 影响机器：chat-home-server Gateway。
- 变更内容：代码后备路由改为 Auth（5050）和 Skyline（5040），删除 `/api/account/auth` 兼容别名、Knife4j 兼容入口过滤和 `feign-account` 自动补齐；部署迁移不再要求 `/api/account`。Nacos `gateway.routes` 删除 `auth-account-compat`、`account`、`feign-account`。
- 机器侧操作：先部署网关，再修改 Nacos 生产与开发 Data ID。
- 验证命令：yarn test:full；`/api/auth/health`、`/api/skyline/health/live` 返回 UP，`/api/account/health` 返回 404，管理端登录正常。
- 回滚方法：回退本次网关提交，并在 Nacos 恢复三条 Account 路由。

## 2026-09-24：网关访问日志记录请求体，业务异常日志补充执行方法

- 影响机器：chat-home-server Gateway。
- 关联版本：@wlisfes/chat-web-base-schema@1.6.43。
- 变更内容：共享包在网关流式转发时旁路复制 JSON、表单和文本请求体（最多 4KB），访问日志的 body 不再为空，敏感字段显示为 [已隐藏]；转发给下游的请求体保持不变。
- 机器侧操作：无，随网关镜像发布。
- 验证命令：yarn test:full；POST /api/account/user/update 传入错误手机号，Dozzle 中网关日志 body 应显示入参，password 等字段为 [已隐藏]。
- 回滚方法：回退本次网关提交，共享包依赖恢复为 1.6.41。
## 2026-09-23：Knife4j 聚合文档不再给 Feign 加上 /api 前缀

- 影响机器：chat-home-server Gateway。
- 变更内容：转发下游 /api/swagger-json 时，把业务路径写成 /api/{service}/...，/feign/** 与 /internal/** 保持原路径；去掉 Knife4j servicePath，避免试调变成 /api/auth/feign/...。共享包升级到 @wlisfes/chat-web-base-schema@1.6.36。
- 验证命令：yarn test:full；打开 /doc.html 选鉴权服务，Feign 试调路径应为 /feign/auth/permission/authorized-principal，登录接口仍为 /api/auth/token/login。
- 回滚方法：回退本次网关提交。

## 2026-09-18：Nest POST 默认 HTTP 201 对外改成 200

- 影响机器：`chat-home-server` Gateway。
- 变更内容：下游 Nest POST 默认 201 时，网关转发给客户端改成 HTTP 200，日志也记 200 INFO。HTTP 4xx/5xx 仍当失败；2xx 继续读响应体业务码，业务码非 200 仍记 ERROR。
- 验证命令：`yarn test`；POST `/api/finance/currency/exchange/column` 成功时客户端和 Dozzle 都应是 200 INFO，不应再出现 201 ERROR。
- 回滚方法：回退本次网关提交。

## 2026-09-18：WireGuard 双机防火墙禁止互抢

- 影响机器：`chat-home-server`（`10.66.0.2`）、另一台客户端 `10.66.0.3`、云端 Nginx `10.66.0.1`、公网 `chat-web-redis.lisfes.cn:6379`。
- 事故级别：P0 预防。此前把防火墙 Remote 写成单个对端后，会出现“改这边那边断、改那边这边断”。
- 根因：Windows 入站规则 RemoteAddress 被收成 `10.66.0.1` 或 `10.66.0.3` 之一；遗留规则 `Chat Web Rabbit Kafka via WireGuard` 也只放行云端。
- 正确处置：主规则 Remote 固定 `10.66.0.0/24`；清理单 IP 遗留规则；云端上游永远 `10.66.0.2`；计划任务只修监听不改防火墙。规约见 `AGENTS.md` 与 `deploy/RUNBOOK.md`。
- 验证命令：`Get-NetFirewallRule -DisplayName 'Chat Web infrastructure via WireGuard' | Get-NetFirewallAddressFilter` 的 Remote 为 `10.66.0.0/24`；遗留单 IP 规则不存在；公网 Redis `PING` 返回 `-NOAUTH` 或 `PONG`。
- 回滚方法：禁止把 Remote 再改回单个对端 IP。


## 2026-09-18：P0 事故，Redis 公网入口 portproxy 监听丢失

- 影响机器：`chat-home-server`、公网 `chat-web-redis.lisfes.cn:6379`，以及同一条 WireGuard 代理上的 RabbitMQ/Kafka。
- 事故级别：P0。开发客户端连公网 Redis 失败；Docker 内 Auth/业务 Redis 正常。
- 根因：`netsh portproxy` 规则还在，但 Docker Desktop / WireGuard 重启后 `10.66.0.2:18080`–`18083` 不再 `LISTENING`。云端 Nginx 接受 TCP 后上游拒绝，客户端看到 RST 或超时。
- 正确处置：新增 `repair-wireguard-portproxy.ps1`；`allow-wireguard-infrastructure.ps1` 会把它安装到 `C:\ProgramData\chat-web\` 并注册 SYSTEM 任务 `ChatWeb-WireGuard-PortProxy`（开机 + 每 5 分钟）。禁止把 Redis 映射回 WG 网卡。
- 验证命令：`netstat -ano | findstr LISTENING | findstr 18080`；对本机 `127.0.0.1:16379` 和 `chat-web-redis.lisfes.cn:6379` 发送 Redis `PING`，应返回 `-NOAUTH` 或 `PONG`。
- 回滚方法：删除计划任务 `ChatWeb-WireGuard-PortProxy`，不要删除 Redis 数据卷。完整事故见 `deploy/RUNBOOK.md`。


## 2026-09-17：网关按业务码记录错误日志

- 影响机器：chat-home-server。
- 关联版本：Gateway v1.0.1；@wlisfes/chat-web-base-schema@1.6.33。
- 变更内容：转发结果按业务码 code !== 200 记 ERROR，不再把 HTTP 200 包装的业务失败记成 INFO；无可用实例或初始化失败时写入 x-business-code: 503。升级共享包到 1.6.33。
- 机器侧操作：更新 Gateway 镜像。
- 验证命令：yarn test:full；请求业务码非 200 的接口后，Dozzle 中 Gateway 转发日志应为 ERROR。
- 回滚方法：回退 Gateway 镜像到上一完整 Git SHA。

## 2026-09-17：Gateway 部署验收被 CRM 不可达实例拖死

- 影响机器：`chat-home-server`。
- 事故级别：P0。Gateway 镜像已切换成功，但 `Verify service routes` 因 `/api/crm/health` 超时失败。Nacos 仍把 CRM 标为健康，验收脚本会一直打这条路由约 18 分钟。
- 根因：CRM 仍强制注册 WireGuard `10.66.0.2:5020`，同机 Gateway 连不上。Account/Auth/Finance/Skyline 已改为注册容器网卡 IP。
- 正确处置：CRM 停止默认/继承 `NACOS_REGISTER_IP`，生产删除该项并重建容器。Gateway 验收失败时打印服务名和路径。
- 验证命令：Gateway 容器内及公网 `GET /api/crm/health` 返回业务 `code=200` 后，重跑 Gateway 部署。
- 回滚方法：禁止把 CRM 生产注册地址写回 `10.66.0.2`。完整事故见 `deploy/RUNBOOK.md`。

## 2026-09-17：P0 事故，生产 Nginx 禁止用本地 Gateway 换入口

- 影响机器：`chat-home-server`、本机 Nginx、生产登录页 `https://chat.lisfes.cn`。
- 事故级别：P0。登录验证码跨域失败，控制台 `CORS: No Access-Control-Allow-Origin` + `net::ERR_FAILED 200`。
- 根因：本机 Nginx 优先 `host.docker.internal:5000`，把整个生产 Gateway 换成本地 `yarn dev`。CORS/鉴权头不再由 Docker Gateway 签发。叠加 Helmet 默认 `CORP=same-origin`。
- 不要误判：本地业务服务以更高 `NACOS_REGISTER_WEIGHT` 注册、Gateway 按权重转发到本地，这是正常联调，不是这次事故。
- 错误处置：先改 Nacos CORS 白名单；用 Nginx 换入口来做本地优先；把本地高权重转发也当成故障一并禁掉。
- 正确处置：生产 Nginx 只反代 Docker Gateway 并覆盖 `CORP=cross-origin`；Gateway `helmet` 显式 `cross-origin`。本地接流量用 Nacos 权重 + Gateway 可达的 `NACOS_REGISTER_IP`。
- 验证命令：`curl -sI -H "Origin: https://chat.lisfes.cn" https://chat-web.lisfes.cn/api/auth/codex/write` 必须同时有 ACAO、ACAC 和 `CORP=cross-origin`。
- 回滚方法：禁止回滚到 `host.docker.internal:5000` 优先的生产入口。完整事故见 `deploy/RUNBOOK.md`。


## 2026-09-17：P0 事故，同机业务服务禁止注册 WireGuard 地址

- 影响机器：`chat-home-server`。
- 事故级别：P0。Skyline/Finance/Auth/Account 被强制注册 `10.66.0.2` 后，同机 Gateway 转发业务 503。
- 根因：Docker Desktop 不把业务端口映射到 WireGuard 网卡；Skyline `5040` 还曾被 `CDPSvc` 占用。同机 Gateway 只能访问容器网卡 IP，不能访问 `10.66.0.2:<port>`。
- 错误处置：继续把 `NACOS_REGISTER_IP=10.66.0.2` 写进业务服务。
- 正确处置：业务服务删除 `NACOS_REGISTER_IP` 并重建，注册容器网卡 IP。公网仍走本机 Nginx `80/443` → Gateway。不要为修业务 503 去改 Gateway 自己的 `NACOS_REGISTER_IP`。CRM 后续按同一规则处理，见本文件 2026-09-17 验收失败条目。
- 验证命令：Gateway 容器内及公网 `https://chat.lisfes.cn` 检查 `/api/skyline/health/live`、`/api/finance/health`、`/api/auth/health`、`/api/account/health`、`/api/auth/codex/write` 均为 HTTP 200。
- 回滚方法：禁止回滚到强制业务服务注册 `10.66.0.2` 的部署逻辑。完整事故见 `deploy/RUNBOOK.md`。

## 2026-09-16：修复跨主机服务发现和本地网关接管入口

- 影响机器：`chat-home-server`、云端 Nacos、云端及本机 Nginx。
- 变更内容：部署时统一维护 Gateway 的 `NACOS_REGISTER_IP`；本机 Nginx 优先转发到宿主机本地 Gateway，未运行时回退到 Docker Gateway；WireGuard 防火墙脚本统一放行 Gateway、Account、Auth、Finance、CRM 和 Skyline 端口。
- 机器侧操作：部署后以管理员运行 `deploy/allow-wireguard-infrastructure.ps1`，确认公网 `chat-web.lisfes.cn` 经本机 Nginx 到达当前本地 Gateway。
- 验证命令：检查 Nacos 六个服务实例地址、`Test-NetConnection 10.66.0.2 -Port 5000/5010/5020/5030/5040/5050` 和公网 `/health`。
- 回滚方法：回退 Gateway 镜像和本机 Nginx 配置，恢复仅使用 Docker Gateway 的入口及原有端口白名单。

## 2026-09-16：发布 v1.0.0，网关身份主体补充工号和姓名

- 影响机器：`chat-home-server`。
- 关联版本：Gateway `v1.0.0`；`@wlisfes/chat-web-base-schema@1.6.31`。
- 变更内容：网关校验并签发的身份主体增加不可变字段 `number`、`name`，写入 `x-gateway-principal`。升级共享包到 `1.6.31`。
- 机器侧操作：确认 Auth 已部署本批次后再切换 Gateway 镜像。
- 验证命令：`yarn test`；部署后登录并请求需鉴权接口，下游应能解析到工号和姓名。
- 回滚方法：恢复上一完整 Git SHA。

## 2026-09-14：默认禁止 Nacos 路由自动降级到固定地址

- 影响机器：`chat-home-server`。
- 关联版本：Gateway 当前开发版本。
- 变更内容：新增 `gateway.routes[].fallbackEnabled`，默认值为 `false`。Nacos 实例下线、无健康实例或服务发现异常时，Gateway 不再使用 `fallbackUrl` 继续访问目标服务，并在健康状态中标记为 `unavailable`。
- 机器侧操作：更新 Gateway 镜像；确认 Nacos `chat-web-gateway-service.yaml` 路由均为 `fallbackEnabled: false`（已写入当前云端 Nacos 配置）。
- 验证命令：`curl -i http://127.0.0.1:5000/health`；将测试服务实例设为下线后请求对应 `/api/**`，应返回 502 且不命中固定后备地址；恢复实例后应重新返回 2xx。
- 回滚方法：将对应路由改为 `fallbackEnabled: true`，或回退 Gateway 镜像到上一版本。

## 2026-09-15：修复 Nacos 下线实例仍被网关回退转发

- 影响机器：`chat-home-server`。
- 关联版本：共享包 `@wlisfes/chat-web-base-schema@1.6.18`；Gateway 当前发布提交。
- 变更内容：
    - Gateway 每次解析服务路由时刷新 Nacos 实例状态，避免沿用已下线实例缓存。
    - Nacos 已连接但目标服务没有健康启用实例时不再使用 `fallbackUrl`。
    - 代理解析失败统一返回业务码 `503`，避免异步路由解析异常变成 HTTP 500。
- 机器侧操作：升级 Gateway 依赖到共享包 `1.6.18` 并重建 Gateway 容器；无需修改 Nacos 配置。
- 验证命令：将 `chat-web-account-service` 的 Nacos 实例设置为 `enabled=false`，确认 `/api/account/sheet/tree/structure` 和 `/api/account/sheet/column` 返回业务码 `503`；恢复 `enabled=true` 后确认两个接口恢复成功，并检查 `/health` 的 Account 路由来源为 `nacos`。
- 回滚方法：回退 Gateway 镜像和共享包版本；Nacos 实例的 `enabled` 状态按验证结束时的线上状态恢复。

## 2026-09-09：生产 Nacos 切换为云端域名

- 影响机器：`chat-home-server`。
- 关联版本：当前部署配置变更。
- 变更内容：生产服务使用 `chat-web-nacos.lisfes.cn:8848` 访问云端 Nacos，绕过不稳定的 WireGuard 地址 `10.66.0.1:8848`；Nacos 配置内容和命名空间不变。
- 机器侧操作：更新部署目录 `.env` 的 `NACOS_SERVER`，重建 Gateway 容器并确认健康检查通过。
- 验证命令：检查 `/health`、Nacos 配置加载日志和 `docker ps` 健康状态。
- 回滚方法：将 `NACOS_SERVER` 恢复为原生产地址并使用当前镜像重新执行 `docker compose up -d`。

## 2026-09-05：网关签发身份上下文并统一承载服务间调用

- 影响机器：`chat-home-server`。
- 关联版本：共享包 `@wlisfes/chat-web-base-schema@1.6.0`。
- 变更内容：
    - 网关认证成功后签发 HMAC 身份上下文，通过 `x-gateway-principal` 下发给业务服务；业务服务只做本地验签，不再远程内省。
    - **入口无条件剥离**客户端自带的 `x-gateway-principal`、`x-gateway-service` 头部，防止外部伪造身份。
    - 新增 `/feign/**` 挂载，服务间调用统一经网关按 `/feign/<服务名>` 前缀转发；该前缀不剥离，下游按共享 Feign 客户端的继承路由接收。
    - `GatewayRouteConfig` 新增 `stripPrefix`：`/api/*` 默认剥离，`/feign/*` 默认保留。
- 机器侧操作：
    1. Nacos 新增 `gateway.principal.secret`（至少 32 位随机串，与各业务服务保持一致）和可选的 `gateway.principal.maxAgeSeconds`（默认 60）。
    2. `gateway.routes` 新增 `/feign/account`、`/feign/finance`、`/feign/crm`、`/feign/skyline` 四条路由，`stripPrefix: false`。
    3. `gateway.routes` 新增 `id: auth`、`prefix: /api/auth` 的路由指向鉴权服务；入口认证的内省目标由该路由推导，未配置时回退到 `id: account` 路由，不存在 `gateway.auth.accountServiceName` 配置项。
    4. `gateway.auth.publicPaths` 显式声明后会覆盖默认值，必须同时保留健康检查与文档路径，并增加 `/api/auth/codex/write` 和 `/api/auth/token/login`。
    5. **云端 Nginx 必须继续只转发 `/api/*`**；`/feign/*` 不得对公网开放。
- 验证命令：
    ```bash
    curl -i https://chat-web.lisfes.cn/feign/account/consumer/select     # 必须 404，证明公网不可达
    curl -i -H 'x-gateway-principal: forged' https://chat-web.lisfes.cn/api/account/user/column -X POST   # 必须 401
    curl -i http://127.0.0.1:5000/feign/account/consumer/select -H 'authorization: Bearer <service-token>'
    ```
- 回滚方法：回退网关镜像与共享包版本；Nacos 的 `/feign/*` 路由和 `gateway.principal.*` 可保留，旧版本不读取。

## 2026-09-05：入口认证指向鉴权服务

- 影响机器：`chat-home-server`。
- 关联版本：共享包升级到 `@wlisfes/chat-web-base-schema@1.5.2`；网关源码无改动。
- 变更内容：认证由新增的 `chat-web-auth-service` 承担。`GatewayAuthService` 与 `introspectionPath`（`/internal/auth/token/introspect`）保持不变，仅通过 Nacos 切换目标服务。
- 机器侧操作：
    1. `gateway.routes` 新增 `/api/auth` → `chat-web-auth-service`（回退地址 `http://chat-web-auth-service:5050`）。
    2. `gateway.routes` 新增 `id: auth` 路由指向鉴权服务，入口认证内省目标随之切换。
    3. `gateway.auth.publicPaths` 增加 `/api/auth/codex/write` 和 `/api/auth/token/login`；不要加入 `/api/auth/token/resolver`。
    4. 内部内省路径不得加入 `gateway.routes`。
- 验证命令：
    ```bash
    curl -i https://chat-web.lisfes.cn/api/auth/codex/write
    curl -i -X POST https://chat-web.lisfes.cn/api/auth/token/login -H 'content-type: application/json' -d '{...}'
    curl -i https://chat-web.lisfes.cn/api/account/user/column -H 'authorization: Bearer <access-token>' -X POST
    curl -i https://chat-web.lisfes.cn/api/auth/internal/auth/token/introspect   # 必须 404
    ```
- 回滚方法：把 `id: auth` 路由的 `enabled` 置为 `false`，入口认证自动回退到账号服务；Nacos 配置热更新即刻生效，无需重新部署网关。

## 2026-09-05：迁移网关入口身份认证

- 影响机器：`chat-home-server`；Gateway 与 Account 服务。
- 关联版本：Gateway、Account 当前 `developer` 分支改动；未合并 `main`。
- 变更内容：网关新增入口认证中间件，受保护的 `/api/**` 请求先调用 Account `/internal/auth/token/introspect`；认证客户端使用独立 HTTP 协议，不依赖业务 Feign。Account 继续负责 JWT 与 Redis Session 校验，业务服务继续执行自身权限校验。内部认证使用 `X-Service-Token`，不与用户 `Authorization` 混用。
- 机器侧操作：在 Gateway Nacos `chat-web-gateway-service.yaml` 增加 `gateway.auth` 配置和顶层 `feign.service_token`，在 Account Nacos `chat-web-account-service.yaml` 增加相同的 `feign.service_token`；真实凭据只写入 Nacos，不写入 `.env`、仓库或流水线日志。先部署 Account，再部署 Gateway。
- 验证命令：执行 Gateway、Account 的 `yarn build`、`yarn tsc -p tsconfig.json --noEmit` 和单元测试；部署后验证健康检查、登录/验证码公开访问、无 Token 返回 `401`、错误服务凭据返回 `401`、Account 不可用返回 `503`，并验证业务路由仍执行下游权限校验。
- 回滚方法：恢复 Gateway 与 Account 上一版完整 Git SHA；保留 Nacos `gateway.auth` 和 `feign.service_token` 配置，不删除业务数据。回滚期间关闭 Gateway `gateway.auth.enabled` 或恢复旧镜像行为。

## 2026-09-03：本地 Nacos 客户端端口冲突自动避让

- 影响范围：Gateway 本地开发启动；`chat-home-server` 的生产容器启动命令不变。
- 关联版本：Gateway 本次 `developer` 分支提交。
- 变更内容：`yarn dev`、`yarn start` 和 `yarn debug` 启动前检测 Nacos Node 客户端默认端口 `7777`，冲突时在 `20000-45000` 中随机选择本机可用端口并仅注入当前子进程；不修改 `.env`、Nacos 或 Docker 配置。
- 机器侧操作：无需配置固定 `NODE_CLUSTER_CLIENT_PORT`；继续按现有 Nacos 启动参数运行。
- 验证命令：执行 `yarn prettier --check scripts/start-with-cluster-port.cjs`、`yarn tsc -p tsconfig.json --noEmit`、`yarn build`，并分别验证默认端口空闲和占用场景。
- 回滚方法：恢复本次提交前的 `package.json` 并删除启动包装器；Nacos 与业务数据无需回滚。

## 2026-09-02：更新 Account 模块路由验证

- 影响机器：`chat-home-server`；本次仅更新测试与规约，未合并 `main` 或触发部署。
- 关联版本：Gateway 与 Account 的本次 `developer` 分支提交。
- 变更内容：代理回归用例改用 `/api/account/sheet/**`，验证 Gateway 保留完整公开路径并将 `/sheet/**` 转发给 Account；Account 的 `/api/account/**` 通配路由配置无需调整。
- 机器侧操作：发布 Account 新版本后按现有 Gateway 流程验证，无需修改 Nacos 路由、Nginx 或外部网络。
- 验证命令：执行 `yarn build`、`node test/gateway-proxy-cors.test.cjs`；部署后检查 `/api/account/health` 及 `/api/account/sheet/tree/structure`。
- 回滚方法：恢复上一版 Gateway 与 Account 完整 Git SHA，测试和客户端路径随旧版本恢复。

## 2026-08-31：拆分快速单测与完整校验

- 影响范围：Gateway 本地测试命令；部署机器运行参数不变。
- 关联版本：服务版本 `0.0.1`。
- 变更内容：`yarn test` 改为快速单测，新增 `yarn test:unit`；完整构建与测试使用 `yarn test:full`。
- 机器侧操作：无需额外操作。
- 验证命令：`yarn test:unit`、`yarn test:full`。
- 回滚方法：恢复本次变更前的 `package.json`。

## 2026-08-31：升级共享基础包并统一本地依赖认证

- 影响范围：Gateway 本地开发与后续部署构建。
- 关联版本：`@wlisfes/chat-web-base-schema@1.4.18`。
- 变更内容：Gateway 升级共享基础包，依赖安装统一通过 `scripts/yarn-auth.cjs` 临时读取 GitHub CLI 凭据，避免 GitHub Packages 返回 401；不保存真实 Token。
- 验证命令：`yarn install`、`yarn build`、`yarn test`。
- 回滚方法：恢复上一版 package.json/yarn.lock 与依赖认证脚本。

## 2026-08-30：统一使用共享 Nacos 运行时

- 影响机器：`chat-home-server`（待本次 Gateway 提交合并 `main` 后生效）。
- 关联版本：`@wlisfes/chat-web-base-schema@1.4.17`；Gateway 已完成依赖升级，当前运行中的镜像不变。
- 变更内容：删除 Gateway 内置的 Nacos 配置、注册和发现实现，改由共享包 `NacosModule.forRoot(forRootNacosRuntimeOptions(process.env))` 统一提供；路由预热、健康实例统计和加权后备解析继续由共享 `NacosService` 完成。Nacos Data ID、Group、Namespace、路由和端口不变。
- 机器侧操作：合并 `main` 后重新构建并部署 Gateway；无需修改 Nacos 数据或基础设施端口。
- 验证命令：执行 `yarn format:check`、`yarn build`、`yarn test`；部署后验证 `/health/live`、`/health/ready` 以及 `/api/account`、`/api/finance`、`/api/crm`、`/api/skyline` 路由。
- 回滚方法：恢复上一版 Gateway 完整 Git SHA 和共享包版本；不回滚 Nacos 配置、服务实例或业务数据。

## 2026-08-30：修复 RabbitMQ 与 Kafka 公网 TCP 转发端口冲突

- 影响范围：`chat-home-server` 本机 Docker RabbitMQ/Kafka、WireGuard 端口代理、云端 Nginx stream 公网入口。
- 变更内容：RabbitMQ AMQP 宿主机发布端口固定为 `127.0.0.1:15674`（容器 `5672`），管理端口固定为 `127.0.0.1:15673`（容器 `15672`）；Kafka 宿主机发布端口固定为 `127.0.0.1:19092`（容器 `9092`）。WireGuard 端口代理改为 `18081→15674`、`18082→15673`、`18083→19092`，Redis 的 `18080→16379` 保持不变。公网端口仍为 RabbitMQ `5672`/`15672` 和 Kafka `9092`。
- 脚本变更：`allow-wireguard-infrastructure.ps1` 清理旧的 `10.66.0.2:5672`、`10.66.0.2:15672`、`10.66.0.2:9092` 监听及 Redis 历史规则，仅在 `chat-web-home` 接口放行 `18080`–`18083` 等必要入口。
- 机器侧操作：更新基础设施 Compose 后分别重建 RabbitMQ、Kafka（禁止 `docker compose down -v`，保留数据卷）；以管理员运行端口代理脚本；将云端 Nginx stream 上游改为 `10.66.0.2:18081`（AMQP）、`10.66.0.2:18082`（管理 TCP）、`10.66.0.2:18083`（Kafka），管理台 HTTPS 继续经本机 Nginx `80` 转发到 `chat-web-rabbitmq:15672`。云端配置使用只读 bind mount，原子替换后需强制重建 `chat-web-cloud-nginx`。
- 验证：执行 `docker inspect chat-web-rabbitmq --format '{{json .HostConfig.PortBindings}}'`、`docker inspect chat-web-kafka --format '{{json .HostConfig.PortBindings}}'`、`netsh interface portproxy show v4tov4`；确认三条新代理存在且旧监听不存在。公网分别使用 AMQP 客户端、RabbitMQ 管理台和 Kafka `ApiVersions` 握手验证，不能只依据 TCP 探测。
- 回滚方法：停止公网 RabbitMQ/Kafka 客户端，恢复云端 Nginx 原上游并重新加载；删除 `18081`–`18083` portproxy，将 Compose 宿主机端口恢复为原配置后仅重建对应容器。不得删除 RabbitMQ/Kafka 数据卷。

## 2026-08-30：修复 Redis 公网 TCP 转发端口冲突

- 影响范围：`chat-home-server` 本机 Docker Redis、WireGuard 端口代理、云端 Nginx stream 公网 Redis 入口。
- 关联版本：本机基础设施 Compose 配置；Gateway 部署脚本与运行手册。
- 变更内容：Redis 宿主机发布端口固定为 `127.0.0.1:16379`，容器端口仍为 `6379`；WireGuard 仅开放并监听 `10.66.0.2:18080`，再转发到回环 `16379`；公网 `chat-web-redis.lisfes.cn:6379` 由云端 Nginx 转发到 `10.66.0.2:18080`。端口代理脚本改为幂等清理旧的 `6379`/`16379` Redis 监听规则，并将防火墙放行端口加入 `18080`。
- 机器侧操作：更新本机基础设施 Compose 后仅重建 Redis 容器（禁止 `down -v`），确认外部卷 `20260801231547_redis-data` 保留；运行 `allow-wireguard-infrastructure.ps1`；将云端 `/opt/chat-web-cloud/nginx.conf` 的 Redis 上游改为 `10.66.0.2:18080`，因配置是只读 bind mount，使用 `docker compose -p chat-web-cloud -f /opt/chat-web-cloud/compose.yml up -d --no-deps --force-recreate web` 重新挂载后再验证健康状态。Docker 内服务继续使用 `chat-web-redis:6379`，宿主机程序使用 `127.0.0.1:16379`。
- 验证：执行 `docker inspect chat-web-redis --format '{{json .HostConfig.PortBindings}}'`、`netsh interface portproxy show v4tov4`、`Test-NetConnection chat-web-redis.lisfes.cn -Port 6379`；从云端执行 `nc -vz 10.66.0.2 18080`，并使用明文 Redis 客户端完成认证后 `PING` 返回 `PONG`。确认不存在旧 `10.66.0.2:6379`/`10.66.0.2:16379` 监听规则。
- 回滚方法：停止公网 Redis 客户端，在云端恢复 Nginx 原上游并 reload；删除 `10.66.0.2:18080` 代理，将 Compose 发布端口恢复为 `127.0.0.1:6379:6379` 后重建 Redis。仅使用原外部数据卷恢复，不执行 `docker compose down -v` 或删除 Redis 数据卷。

## 2026-08-30：废弃管理端 Platform 请求头

- 影响机器：`chat-home-server` 与公网 Gateway。
- 关联版本：Gateway 本次完整 Git SHA 镜像；Manager 同步移除 `Platform` 请求头并改用 API 域名加载验证码。
- 变更内容：Gateway CORS 允许请求头列表删除已废弃的 `Platform`；继续由 Nacos `gateway.cors` 提供 `https://chat.lisfes.cn` Origin 和凭据策略，验证码 Cookie 转发逻辑保持不变。
- 机器侧操作：重新部署 Gateway；确认 Nacos 保留 `allowedOrigins: https://chat.lisfes.cn` 和 `credentials: true`，无需修改路由、数据库、Redis 或 Nginx。
- 验证命令：执行 Gateway 类型检查、构建和测试；发布后发送只带 `content-type` 的登录预检，并用 Cookie 会话验证验证码接口到登录接口的转发。
- 回滚方法：恢复上一条健康 Gateway 完整 Git SHA；Nacos Origin、凭据策略和业务数据不回滚。

## 2026-08-30：禁止下游覆盖网关跨域响应头

- 影响机器：`chat-home-server` 与公网 Gateway。
- 关联版本：Gateway 本次完整 Git SHA 镜像；Nacos `chat-web-gateway-service.yaml`。
- 变更内容：网关代理响应时移除下游服务返回的全部 `Access-Control-*` 响应头，跨域策略只由 Gateway 根据 Nacos `gateway.cors` 生成，避免 Account 的通配符 Origin 覆盖 `https://chat.lisfes.cn`。
- 机器侧操作：重新部署 Gateway；无需修改 Account、Manager、数据库、Redis、Nacos 白名单或 Nginx。
- 验证命令：分别向登录接口发送 `OPTIONS` 和带 `Origin: https://chat.lisfes.cn` 的 `POST`，确认两个响应均返回精确 Origin 和 `Access-Control-Allow-Credentials: true`，实际响应不得包含通配符 Origin。
- 回滚方法：恢复上一条健康 Gateway 完整 Git SHA；Nacos 配置和业务数据均不回滚。

## 2026-08-30：修复网关部署权限与注册端口覆盖

- 影响机器：`chat-home-server` 与云端 Nacos。
- 关联版本：Gateway 部署工作流；Nacos `chat-web-gateway-service.yaml`。
- 变更内容：迁移脚本通过临时 Node 容器的标准输入执行，并在部署文件安装后明确检查生产 `.env` 对 Runner 可读；清理遗留 `NACOS_REGISTER_PORT` 等启动覆盖项，使网关注册端口跟随 `PORT=5000`。跨域白名单仍只开放 `https://chat.lisfes.cn`，API 入口仍为 `https://chat-web.lisfes.cn`。
- 机器侧操作：首次修复现有主机上的 `.env` 后重新运行 Gateway 主分支部署流水线；流水线会幂等迁移 Nacos 配置，再重建网关容器。
- 验证命令：执行 `yarn format:check && yarn tsc -p tsconfig.json --noEmit && yarn build && yarn test`；部署后发送管理端 CORS 预检并确认允许 Origin、凭据和 `Platform` 请求头。
- 回滚方法：恢复上一条健康 Gateway 完整 Git SHA；Nacos 配置保持当前白名单，不回滚业务数据。

## 2026-08-30：修复管理端跨域预检

- 影响机器：`chat-home-server` 与云端 Nacos。
- 关联版本：Gateway 本次完整 Git SHA 镜像；Nacos `chat-web-gateway-service.yaml`。
- 变更内容：管理端页面 Origin 继续只在 Nacos `gateway.cors.allowedOrigins` 中开放 `https://chat.lisfes.cn`，并启用 `gateway.cors.credentials: true`；Gateway 固定允许管理端发送 `Platform` 请求头，修复登录和 Token 续期预检被浏览器拦截的问题。云端与本机 Nginx 不添加重复 CORS 响应头。
- 机器侧操作：发布 Gateway 前幂等迁移云端 Nacos CORS 配置，再部署新镜像；无需修改 Manager、数据库、Redis、端口或 Docker 网络。
- 验证命令：向 `https://chat-web.lisfes.cn/api/account/auth/token/login` 发送带 `Origin: https://chat.lisfes.cn`、`Access-Control-Request-Method: POST` 和 `Access-Control-Request-Headers: content-type,platform` 的 `OPTIONS` 请求，确认响应包含允许 Origin、凭据和 `Platform` 请求头。
- 回滚方法：回滚 Gateway 到上一完整 Git SHA；仅在同时回滚 Manager 的跨域请求方式时才关闭 Nacos `credentials`，不删除 `chat.lisfes.cn` Origin，不回滚业务数据。

## 2026-08-29：管理端页面作为浏览器跨域来源

- 影响机器：`chat-home-server` 与云端 `47.119.21.228`。
- 关联版本：Gateway 本次配置提交；Nacos `chat-web-gateway-service.yaml`。
- 变更内容：浏览器页面来源固定为 `https://chat.lisfes.cn`，API 入口固定为 `https://chat-web.lisfes.cn`；Gateway 的跨域白名单需要包含页面 Origin，并保持 `credentials: true` 以支持登录和 Token 续期。
- 机器侧操作：更新 Nacos `gateway.cors.allowedOrigins` 和 `gateway.cors.credentials`，再发布 Gateway 及 Manager。
- 验证命令：访问 `https://chat.lisfes.cn/health`、`https://chat-web.lisfes.cn/health`，并在浏览器确认登录与续期请求不再被 CORS 拦截。
- 回滚方法：恢复上一版 Nacos CORS 配置并回滚 Gateway 镜像；页面静态资源与业务数据不回滚。

## 2026-08-29：基础设施域名统一

- 基础设施公网域名统一按 Docker 容器名命名：`chat-web-mysql.lisfes.cn`、`chat-web-nacos.lisfes.cn`、`chat-web-dozzle.lisfes.cn`、`chat-web-rabbitmq.lisfes.cn`、`chat-web-redis.lisfes.cn`、`chat-web-kafka.lisfes.cn`。
- 云端 Nginx 的 TCP 入口使用容器对应端口 `3306`、`6379`、`5672`、`9092`；Nacos 控制台使用 `https://chat-web-nacos.lisfes.cn/nacos/`，Dozzle 使用 `https://chat-web-dozzle.lisfes.cn/`，RabbitMQ 管理台使用 `https://chat-web-rabbitmq.lisfes.cn/`。
- RabbitMQ 管理台改为经本机 Nginx `80` 端口转发到 `chat-web-rabbitmq:15672`，避免 WireGuard 直连 Windows 发布端口时被主机防火墙拦截。旧域名不再作为公网入口。

## 2026-08-29：统一公网域名前缀

- 影响范围：云端 Nginx、本机网关 Nginx、Gateway 与 Dozzle 公网入口、Nacos 公网入口。
- 关联版本：Gateway 本次配置提交；云端 Nginx `/opt/chat-web-cloud/nginx.conf`。
- 变更内容：正式公网域名统一增加 `chat-` 前缀：`chat-web.lisfes.cn`（Gateway）、`chat-logs.lisfes.cn`（Dozzle）、`chat-nacos.lisfes.cn`（Nacos）。旧公网域名 `web.lisfes.cn`、`logs.lisfes.cn`、`nacos.lisfes.cn` 已从 DNS 与 Nginx 入口移除；证书和转发配置改用新域名。
- 机器侧操作：同步云端 Nginx 配置并 reload；同步 `web-gateway.conf`、`dozzle.conf` 到本机 `chat-web-nginx` 并 reload。Dozzle 和 Nacos 仍只运行在原主机/云端，不新增容器。
- 验证：`curl -k -I https://chat-web.lisfes.cn/health`、`curl -k -I https://chat-logs.lisfes.cn/`、`curl -k -I https://chat-nacos.lisfes.cn/nacos/`；执行两端 `nginx -t` 并确认新域名证书无不匹配。
- 回滚：恢复云端 Nginx 备份和本机两个入口配置后 reload；如需恢复旧域名，还需重新添加对应 DNS 记录和证书域名。

## 2026-08-29：新增云端 Nginx 到本机 Dozzle 的日志入口

- 影响机器：`chat-home-server` 与云端 `47.119.21.228`。
- 关联版本：Gateway 本次完整 Git SHA 镜像；日志域名 `logs.lisfes.cn`。
- 变更内容：云端 Nginx 终止 `logs.lisfes.cn` TLS，经 WireGuard `10.66.0.2:80` 转发到本机 Nginx，再由本机转发到 `chat-web-dozzle:8080`；Dozzle 不在云端安装或保存。Dozzle 静态资源启用 gzip 和一年 immutable 缓存，实时日志接口保留 WebSocket 长连接和关闭缓冲。
- 机器侧操作：云端签发 `/etc/letsencrypt/live/logs.lisfes.cn` 证书并更新 `/opt/chat-web-cloud/nginx.conf`；部署流水线同步 `deploy/dozzle-ingress.conf` 到本机 `chat-web-nginx` 并 reload。原 `logs.lisfes.com` 继续作为本机直连兼容入口，不作为公网入口。
- 验证命令：访问 `https://logs.lisfes.cn/` 应跳转 Dozzle 登录页；检查 `curl -k -I -H 'Accept-Encoding: gzip' https://logs.lisfes.cn/assets/main-PgmtVYCl.js` 返回 `Content-Encoding: gzip` 和 `Cache-Control: public, max-age=31536000, immutable`；执行 `docker exec chat-web-nginx nginx -t`。
- 回滚方法：恢复云端 Nginx 备份并 reload，删除本机 `logs.lisfes.cn` Server 配置后 reload；Dozzle 容器、Docker 日志和 `logs.lisfes.com` 兼容入口不受影响。

## 2026-08-29：优化 Knife4j 文档页首次加载

- 影响机器：`chat-home-server` 与云端 `47.119.21.228`。
- 关联版本：Gateway 本次完整 Git SHA 镜像；公网域名 `web.lisfes.cn`。
- 变更内容：Gateway 对 Knife4j `doc.html` 去除不会影响当前页面的预加载 chunk；本机 Nginx 为带 hash 的 JS、CSS、字体和图片启用 gzip，并设置一年 immutable 缓存，减少首次打开文档页的传输量和后续重复下载。
- 机器侧操作：Gateway 部署流水线同步 `web-gateway.conf` 并 reload 本机 Nginx；云端 Nginx 继续透传本机已压缩的静态资源，无需修改 TLS 或 WireGuard 配置。
- 验证命令：执行 `yarn format:check`、`yarn test`；检查 `curl -k -I -H 'Accept-Encoding: gzip' https://web.lisfes.cn/assets/js/chunk-vendors.8e9185cb.js` 返回 `Content-Encoding: gzip` 和 `Cache-Control: public, max-age=31536000, immutable`，访问 `https://web.lisfes.cn/doc.html` 确认页面正常渲染。
- 回滚方法：恢复上一条健康 Gateway 完整 SHA，并将本机 `web-gateway.conf` 恢复为旧版本后 reload Nginx；浏览器缓存可自然失效，不涉及 Nacos、数据库或业务服务。

## 2026-08-29：新增云端 web 域名到本机 Gateway 的入口

- 影响机器：`chat-home-server` 与云端 `47.119.21.228`。
- 关联版本：Gateway 本次完整 Git SHA 镜像；公网域名 `web.lisfes.cn`。
- 变更内容：本机共享 Nginx 新增 `web.lisfes.cn` 内网入口，将请求转发到 `chat-web-gateway-service:5000`；云端 Nginx 通过 WireGuard `10.66.0.2:80` 转发公网 HTTPS 请求。
- 机器侧操作：云端 Nginx 配置 `web.lisfes.cn` 的 HTTP→HTTPS、TLS 和 WireGuard 上游；本机部署流水线自动同步入口并 reload。
- 验证命令：访问 `https://web.lisfes.cn/health` 及 `https://web.lisfes.cn/api/skyline/health/live`，确认状态码正常。
- 回滚方法：删除云端 `web.lisfes.cn` Server 配置和本机 `web-gateway.conf`，reload 两端 Nginx；Gateway 镜像可独立回滚。

## 2026-08-29：Skyline 接入统一网关

- 影响机器：`chat-home-server`。
- 关联版本：Gateway 本次完整 Git SHA 镜像；Nacos Data ID `chat-web-gateway-service.yaml`。
- 变更内容：新增 `/api/skyline/**` 路由，使用 Nacos 服务名 `chat-web-skyline-service` 并以 `http://chat-web-skyline-service:5040` 作为后备地址；流水线增加 Skyline 路由验证。
- 机器侧操作：部署迁移脚本幂等追加 Skyline 路由，网关订阅配置后立即生效；Skyline 的独立域名入口由 Skyline 仓库部署流程清理。
- 验证命令：访问 `http://127.0.0.1:5000/api/skyline/health/live`，预期返回 `{"status":"UP"}`。
- 回滚方法：从 Nacos `gateway.routes` 删除 Skyline 路由并恢复上一条健康 Gateway 完整 SHA；不回滚 Skyline 服务数据。

## 2026-08-29：移除本地 Nacos 路由模板

- 影响机器：`chat-home-server`；本次仅调整仓库文件，不触发镜像构建或线上部署。
- 关联版本：Gateway `developer` 分支工作区。
- 变更内容：删除 `config/nacos/chat-web-gateway-service.yaml`。Gateway 运行时只从云端 Nacos Data ID `chat-web-gateway-service.yaml` 加载路由、跨域、限流和服务发现配置。
- 机器侧操作：无需修改 Nacos 配置或现有容器；后续更新路由直接在 Nacos 控制台操作。
- 验证命令：确认 `rg` 全仓库无代码读取该文件，并执行 `yarn build && yarn test`。
- 回滚方法：从上一版本恢复该参考文件即可，不影响运行中的 Nacos 配置和服务实例。

## 2026-08-29：统一网关监听端口为 5000

- 影响机器：`chat-home-server`；Company Runner 当前离线，本次不等待其部署结果。
- 关联版本：Gateway 本次 `developer` 配置提交；未合并 `main`，不触发镜像构建或线上部署。
- 变更内容：Gateway 容器、Nacos 注册、健康检查和本地文档端口由 `3999` 统一为 `5000`；Account、Finance、CRM 后备地址同步为 `5010`、`5030`、`5020`。
- 机器侧操作：下次部署重新创建 Gateway 容器，使 `PORT=5000` 生效；Nacos 路由前缀、域名、Docker 网络和限流配置不变。
- 验证命令：检查 `docker inspect` 中的 `PORT=5000`、访问 `/health/live` 以及 `/api/account/health`、`/api/finance/health`、`/api/crm/health`。
- 回滚方法：恢复上一条健康 Gateway 完整 SHA，并将 Nacos `server.port`、注册端口和后备地址恢复为旧值。

## 2026-08-29：统一环境示例并补充 Nacos 鉴权迁移

- 影响机器：`chat-home-server`；Company Runner 当前离线，本次不等待其部署结果。
- 关联版本：Gateway 本次 `developer` 配置提交；未合并 `main`，不触发镜像构建或线上部署。
- 变更内容：根目录与部署目录 `.env.example` 统一只描述启动和 Nacos 参数，网关路由、限流和跨域配置继续由云端 Nacos 管理；路由迁移脚本增加 Nacos 登录令牌读取和发布支持。
- 机器侧操作：无需修改 Nacos 路由、端口或 Docker 网络；确认部署主机 `.env` 保留 Nacos 用户名和密码，真实密钥不得提交仓库。
- 验证命令：执行 `yarn build`；运行路由迁移脚本读取鉴权 Nacos 配置，并检查 `/health/live` 及三条代理路由。
- 回滚方法：恢复上一条健康 Gateway 完整 SHA；Nacos 路由、业务服务与数据均不回滚。

## 2026-08-29：部署拓扑收敛到 chat-home-server

- 影响机器：仅 `chat-home-server`；原另一台部署机器已废弃并下线，不再创建部署任务。
- 关联版本：Gateway 本次 `developer` 配置提交；未合并 `main`，不触发镜像构建或线上部署。
- 变更内容：删除 Company/Home 双机矩阵，Runner 选择标签统一为 `chat-home-server`，继续使用 `production-home` Environment 和 `/opt/chat-web-gateway-service` 部署目录。
- 机器侧操作：Gateway 仓库在线 Runner 的自定义标签已由 `chat-server-home` 更新为 `chat-home-server`，systemd 服务保持运行；废弃机器的离线 Runner 登记已从 GitHub 删除，若要恢复只能使用新 Token 重新注册。无需修改 `.env`、Nacos 路由、端口或 Docker 网络。
- 验证命令：校验 Actions YAML，确认现行配置不再引用 `chat-server-company`、`chat-server-home`、`production-company` 或部署矩阵。
- 回滚方法：若新标签无法调度，仅把当前单机任务和在线 Runner 的自定义标签临时改回 `chat-server-home`；不得恢复废弃机器的部署任务，Nacos 路由与业务数据不回滚。

## 2026-08-26：根目录运行配置收口到 Nacos

- 影响机器：Company、Home；容器部署参数和双机矩阵不变。
- 关联版本：`@wlisfes/chat-web-base-schema@1.4.10`、Gateway 本次完整 Git SHA 镜像；Nacos Data ID `chat-web-gateway-service.yaml`。
- 变更内容：根目录 `.env.example` 仅保留 `NODE_ENV`、`PORT` 和 Nacos 建连字段；服务后备地址不再出现在根示例，运行时统一读取 Nacos 远端动态路由，仓库原有 `config/nacos/chat-web-gateway-service.yaml` 仅作为结构参考。
- 机器侧操作：两台机器继续维护各自 Namespace 中的 Gateway 路由；服务器 `deploy/.env` 和部署迁移脚本保持不变，不得使用根目录示例覆盖生产文件。
- 验证命令：执行 `yarn format:check && yarn test`；确认根 `.env.example` 的有效键只有 `NODE_ENV`、`PORT`、`NACOS_SERVER`、`NACOS_NAMESPACE`，并验证 Account、Finance、CRM 三条 Nacos 路由。
- 回滚方法：恢复上一条健康 Gateway 完整 SHA；保留当前 Nacos 路由，业务服务和数据不回滚。

## 2026-08-26：同步 Nacos 运行时共享包版本

- 影响机器：Company、Home；两台机器继续部署同一个 Gateway 完整 Git SHA 镜像。
- 关联版本：`@wlisfes/chat-web-base-schema@1.4.9`；Gateway 本次完整 Git SHA 镜像。
- 变更内容：将共享包精确升级到 1.4.9，与 Account、Finance、CRM、Skyline 的 Nacos 运行时契约保持一致；Gateway 继续使用仓库内独立 Nacos 模块，路由和注册行为不变。
- 机器侧操作：无需修改 Gateway `.env`、Nacos 路由、端口、数据库、Redis、Runner、部署目录或外部网络。
- 验证命令：执行 `yarn format:check && yarn test` 和 `IMAGE=example.invalid/chat-web-gateway-service:compose-check docker compose --env-file deploy/.env.example -f deploy/compose.yml config --quiet`；部署后检查 `/health/live` 及 Account、Finance、CRM 健康代理。
- 回滚方法：恢复上一条健康 Gateway 完整 SHA 镜像；无需回滚业务服务、数据库、Redis 或 Nacos 数据。

## 2026-08-25：移除 OpenTelemetry 运行依赖

- 影响机器：Home；Company 当前离线，本次不等待其部署结果。
- 关联版本：Gateway 本次完整 Git SHA 镜像。
- 变更内容：移除 OpenTelemetry 自动插桩、OTLP Trace/指标导出和 Alloy 地址配置；保留单行 JSON、请求 ID 与 Docker 日志轮转。
- 机器侧操作：部署脚本会从现有 `.env` 自动移除遗留 `OTEL_*` 和 OpenTelemetry `NODE_OPTIONS`；无需修改 Nacos、端口或网络。
- 验证命令：执行 `yarn format:check && yarn test` 和 Compose 配置校验；部署后确认容器环境中不存在 `NODE_OPTIONS`、`OTEL_*`，并验证 `/health/live` 及三个业务服务健康代理。
- 回滚方法：恢复上一条健康 Gateway 完整 SHA 镜像；业务服务与数据不回滚。

## 2026-08-23：接入统一日志、指标与链路追踪

- 影响机器：Home；Company 当前离线，本次不等待其部署结果。
- 关联版本：`@wlisfes/chat-web-base-schema@1.4.6`、`@opentelemetry/auto-instrumentations-node@0.79.0`；Gateway 本次完整 Git SHA 镜像。
- 变更内容：Nest 启动与请求日志统一输出单行 JSON，并关联 `requestId`、`traceId`、`spanId`；自动采集 HTTP、Nest、跨服务调用和 Node 运行指标，通过 Alloy OTLP/HTTP 上报到 Tempo 与 Prometheus；部署脚本把镜像完整 SHA 写入 `service.version`。
- 机器侧操作：先部署 `chat-web-observability`，确认 `chat-web-alloy:4318` 在 `chat-web-infrastructure` 网络内可达；现有 `.env` 无需新增必填项，默认环境标识为 `production-home`。
- 验证命令：执行 `yarn format:check && yarn test` 和 `docker compose --env-file deploy/.env.example -f deploy/compose.yml config --quiet`；部署后验证 `http://127.0.0.1:3999/health/live`，并在 Grafana 查询 `service=chat-web-gateway-service` 的日志、指标和 Trace。
- 回滚方法：恢复上一条健康 Gateway 完整 SHA 镜像；无需回滚数据库、Redis、Nacos 或观测平台数据。

## 2026-08-23：升级 Knife4j 响应模型解析

- 影响机器：Home；Company 当前离线，本次不等待其部署结果。
- 关联版本：`@wlisfes/chat-web-base-schema@1.4.4`、`nestjs-knife4j-plus@1.0.9`；Gateway 本次完整 Git SHA 镜像。
- 变更内容：替换停止维护且无法展开 OAS3 嵌套响应字段的旧版 `nest-knife4j`，升级到支持 OAS3 组合 Schema 和响应示例解析的 Knife4j UI；统一响应中的 `data` 业务字段、字段类型、中文说明和完整示例可在聚合文档中显示。
- 机器侧操作：由流水线重新构建并拉取 Gateway 镜像；无需修改 Nacos 路由、跨域、`.env`、数据库、Redis、端口、Runner、部署目录或网络。
- 验证命令：执行 `yarn format:check --end-of-line auto && yarn test`；部署后刷新 `/doc.html`，检查 Account 菜单详情和 CRM 短信应用更新接口的响应参数与响应示例。
- 回滚方法：恢复上一条健康 Gateway 完整 SHA 镜像；无需回滚 Nacos、数据库或 Redis。

## 2026-08-23：补全网关接口文档模型

- 影响机器：Home；Company 当前离线，本次不等待其部署结果。
- 关联版本：`@wlisfes/chat-web-base-schema@1.4.2`；Gateway 本次完整 Git SHA 镜像。
- 变更内容：网关信息、服务发现状态、路由健康信息、存活检查和 302 文档跳转均改用聚合 Swagger/Apifox 装饰器并提供明确响应类型；新增 OpenAPI 自动完整性测试和格式检查脚本。
- 机器侧操作：无需修改 Nacos 路由、跨域、`.env`、数据库、Redis、端口、Runner、部署目录或网络。
- 验证命令：执行 `yarn format:check --end-of-line auto && yarn test`；部署后检查 `/api/swagger-json`、`/health`、`/health/live` 和 `/gateway`。
- 回滚方法：恢复上一条健康 Gateway 完整 SHA 镜像；无需回滚 Nacos、数据库或 Redis。

## 2026-08-23：同步共享 Feign 运行时版本

- 影响机器：Company、Home。
- 关联版本：`@wlisfes/chat-web-base-schema@1.3.0`；Gateway 本次完整 Git SHA 镜像。
- 变更内容：同步共享包 1.3.0，与 Account、Finance、CRM 使用同一响应、日志和 Feign 运行时版本；Gateway 继续只负责公开路由和反向代理，不作为业务 Feign 调用方。
- 机器侧操作：无需修改 Nacos 路由、跨域、`.env`、端口、Runner、部署目录或网络。
- 验证命令：执行 `yarn format:check && yarn test`；部署后检查 `/api/health` 及 Account、Finance、CRM 代理路由。
- 回滚方法：恢复上一条健康 Gateway 镜像；不回滚业务服务数据库和 Nacos。

## 2026-08-23：同步共享鉴权运行时版本

- 影响机器：Company、Home。
- 关联版本：`@wlisfes/chat-web-base-schema@1.2.2`；Gateway 本次完整 Git SHA 镜像。
- 变更内容：升级共享运行时依赖以保持微服务版本一致；Gateway 继续只负责路由与协议边界，不引入 Account 会话、JWT 密钥或业务数据库访问，Bearer Token 原样转发给业务服务统一校验。
- 机器侧操作：无需修改 `.env`、Nacos 路由、数据库、Redis、端口、Runner、部署目录或网络。
- 验证命令：执行 `yarn build` 和 Compose 配置校验；部署后验证 Gateway、Account、Finance、CRM 健康转发。
- 回滚方法：恢复上一条健康 Gateway 完整 SHA 镜像；无需回滚 Nacos、数据库或 Redis。

## 2026-08-23：新增 CRM 服务动态路由

- 影响机器：Company、Home；需与 CRM 首次发布处于同一部署窗口。
- 关联版本：`chat-web-crm-service` 首个正式版本；Gateway 本次完整 Git SHA 镜像。
- 变更内容：Nacos `gateway.routes` 新增唯一服务前缀 `/api/crm`，转发到 `chat-web-crm-service:3020`；部署迁移脚本幂等追加 CRM 路由，源码不硬编码代理；部署后在最长 10 分钟内等待并验证 Account、Finance、CRM 三个健康端点，兼容新服务首次上线的跨仓库部署时序。
- 机器侧操作：无需新增数据库或 Redis 配置；确认 CRM 已注册到同一 Nacos Namespace/Group，并保持 `chat-web-infrastructure` 网络可达。
- 验证命令：执行 `yarn build`；部署后检查 `/api/account/health`、`/api/finance/health`、`/api/crm/health` 的业务 `code=200`，并确认 `/api/crm/sms/**` 正确剥离服务前缀。
- 回滚方法：从 Nacos `gateway.routes` 删除 CRM 条目并回滚 Gateway 镜像；不影响 CRM 数据库和容器。

## 2026-08-22：共享请求日志与 Docker 日志轮转

- 影响机器：Company、Home；需与 Account、Finance、Manager 同一发布窗口部署。
- 关联版本：`@wlisfes/chat-web-base-schema@1.1.7`；Gateway 本次完整 Git SHA 镜像。
- 变更内容：在现有共享请求上下文后接入结构化请求日志，记录服务、`logId`、方法、URL、状态码、来源与耗时，并脱敏敏感入参；Docker `json-file` 轮转从保留 5 个文件调整为 30 个。路由仍只有 `/api/account`、`/api/finance` 等服务名称前缀，不新增 Consumer 服务。
- 机器侧操作：无需修改 `.env`、Nacos 路由、数据库、Redis、端口、Runner、部署目录或网络；先部署业务服务，再部署 Gateway。
- 验证命令：执行 `yarn build` 和 `docker compose -f deploy/compose.yml config --quiet`；部署后验证 Gateway、Account、Finance 健康转发、`/api/account/consumer/**` 及 `docker inspect chat-web-gateway-service --format '{{json .HostConfig.LogConfig}}'`。
- 回滚方法：同时回滚 Gateway、Account、Finance、Manager 到上一组兼容镜像；Nacos 路由无需回滚。

## 2026-08-22：恢复服务名称前缀并共享请求上下文

- 影响机器：Company、Home；需与 Account、Finance、Manager 同一发布窗口部署。
- 关联版本：`@wlisfes/chat-web-base-schema@1.1.5`；Gateway 本次完整 Git SHA 镜像。
- 变更内容：Account 对外路由固定为服务名称前缀 `/api/account`，Consumer 仅作为 Account 内部 `/consumer/**` 模块，不新增独立 Gateway 路由；Finance 保持 `/api/finance`。请求 ID 中间件改用共享包无 TypeORM 副作用的 `request-context` 独立入口，并删除 Gateway 本地重复 `src/common` 文件。
- 机器侧操作：部署脚本在 Company、Home 各自 Nacos Data ID 内把遗留 Account 根前缀 `/api` 原地迁移为 `/api/account`，不复制或覆盖整份跨机器配置；无需修改 `.env`、数据库、Redis、端口、Runner、部署目录或外部网络。
- 验证命令：执行 `yarn build`；部署后验证 `/health/live`、`/api/account/health`、`/api/finance/health` 的业务 `code=200`，并确认 `/api/account/consumer/column` 能转发到 Account。
- 回滚方法：同时回滚 Gateway 和 Manager 到上一组健康镜像，并将 Nacos Account 前缀恢复为上一版本使用的值；不回滚数据库或其他服务数据。

## 2026-08-19：共享基础包 1.1.2 与网关数据边界

- 影响机器：Company、Home。
- 关联版本：`@wlisfes/chat-web-base-schema@1.1.2`；Gateway 本次完整 Git SHA 镜像。
- 变更内容：锁定共享基础包 1.1.2，并在仓库规则中明确 Gateway 不连接业务数据库、不读取业务 Redis。部署幂等迁移历史 `/api/windows/finance` 到 `/api/finance`、`/api/account` 到 `/api`，随后从 Gateway 容器验证 Finance 新路由业务 `code=200`；端口 3999、响应封装和服务发现不变。
- 机器侧操作：Company、Home 的部署会原地更新各自 Nacos Gateway Data ID 中的旧路由前缀，不复制另一台配置；读取 Company 历史 CRLF `.env` 时会移除行尾回车再选择 Docker 网络。无需修改 `.env`、数据库、Redis、端口、Runner、部署目录或外部网络。合并后由双机矩阵部署同一完整 SHA。
- 验证命令：`yarn build`；部署后执行 `docker inspect chat-web-gateway-service --format '{{.Config.Image}} {{.State.Health.Status}}'`、`curl -fsS http://127.0.0.1:3999/health/live`、`curl -fsS http://127.0.0.1:3999/api/health` 和 `curl -fsS http://127.0.0.1:3999/api/finance/health`。
- 回滚方法：将两台机器恢复到上一条健康 Gateway SHA；无需回滚 Nacos、数据库、Redis 或其他服务。

## 2026-08-19：共享基础包 1.1.1 联动升级

- 影响机器：Company、Home。
- 关联版本：`@wlisfes/chat-web-base-schema@1.1.1`；网关本次完整 Git SHA 镜像。
- 变更内容：将共享基础包升级到包含 Redis、Nacos、Auth 和 MySQL 隔离运行时子路径的 1.1.1；网关继续只加载共享响应子路径，本地服务发现、动态路由和端口 3999 行为不变。锁文件固定到已发布版本，Docker 仍通过临时 BuildKit Secret 下载私有包。
- 机器侧操作：无需修改 `.env`、Nacos 路由、端口、Runner、部署目录或外部网络；合并后由现有双机矩阵部署同一完整 SHA。
- 验证命令：`yarn build`；部署后分别执行 `docker inspect chat-web-gateway-service --format '{{.Config.Image}} {{.State.Health.Status}}'`、`curl -fsS http://127.0.0.1:3999/health/live`、`curl -fsS http://127.0.0.1:3999/api/health` 和 `curl -fsS http://127.0.0.1:3999/api/finance/health`。
- 回滚方法：将两台机器恢复到上一条健康网关 SHA；无需回滚 Nacos、数据库或其他服务容器。

## 2026-08-18：移除 Account 与 Windows 公网前缀

- 影响范围：Company、Home；Gateway、Manager、Account 与 Finance 的公网 API 路径。
- 关联版本：本次 Gateway 与 Manager 联动发布的完整 Git SHA。
- 变更内容：Account 公网路由由 `/api/account/**` 改为 `/api/**`，Finance 由 `/api/windows/finance/**` 改为 `/api/finance/**`；Gateway 允许 `/api` 作为根路由前缀，并继续按前缀长度优先匹配 Finance，避免被 Account 根路由截获。
- 部署可靠性：两台 Runner 访问 GHCR 多次出现 EOF，镜像拉取默认重试由 3 次提高到 8 次，仍保持递增退避且失败后不切换容器。
- 机器侧操作：先发布支持 `/api` 根前缀的 Gateway，再将两台机器 Nacos `chat-web-gateway-service.yaml` 切换为新路由，最后发布使用新路径的 Manager；禁止在旧 Gateway 上提前发布 `/api` 根路由。

### 验证

```bash
curl -fsS http://127.0.0.1:3999/api/health
curl -fsS http://127.0.0.1:3999/api/finance/health
curl -sS http://127.0.0.1:3999/api/auth/me
```

预期两个健康接口返回业务 `code=200`，未登录 Account 接口返回业务 `code=401`，旧 `/api/account/**` 与 `/api/windows/finance/**` 不再作为正式入口。

### 回滚

- 先把 Nacos 路由恢复为 `/api/account` 与 `/api/windows/finance`，确认旧路径恢复后再回滚 Gateway 和 Manager 镜像。
- 两个后端服务、数据库、服务名及容器端口均未变化，无需回滚数据。

本文件只记录会影响服务器构建、部署、启动或运行的变更，不记录密码、Token、私钥和真实 `.env`。

新增记录必须包含：影响范围、关联版本、变更内容、机器侧操作、验证方式和回滚方式。最新记录放在最前面。

## 2026-08-18：接入 Finance 服务路由与共享响应升级

- 影响范围：Company、Home 网关和财务中心管理页面。
- 关联版本：`chat-web-finance-service` 首个部署版本；`@wlisfes/chat-web-base-schema@1.0.8`；网关本次路由提交。
- 变更内容：Nacos 路由示例和无 Nacos fallback 同时新增 `/api/windows/finance`，转发到 `chat-web-finance-service:3010` 并剥离公开前缀；新增 `FINANCE_SERVICE_URL` 环境覆盖。共享响应升级到 1.0.8，供协议型接口正确保留原生 HTTP 状态。
- 机器侧操作：两台 Nacos 的 `chat-web-gateway-service.yaml` 增加 Finance 路由；确认 Finance 与 Gateway 均加入 `chat-web-infrastructure`。

### 验证

```bash
curl -fsS http://127.0.0.1:3999/api/windows/finance/health
curl -sS -X POST http://127.0.0.1:3999/api/windows/finance/brand/column -H 'Content-Type: application/json' -d '{"page":1,"size":10}'
```

### 回滚

- 从 Nacos 移除 Finance 路由并恢复上一条网关镜像；Finance 数据库和容器不随网关回滚删除。

## 2026-08-18：统一响应模块与 GitHub Packages 构建认证

- 影响范围：Company、Home 网关及管理端 API 调用。
- 关联版本：网关本次共享响应接入提交；`@wlisfes/chat-web-base-schema@1.0.6`。
- 容器与端口：服务和健康检查端口仍为 `3999`；Docker 构建新增只读使用仓库 `GITHUB_TOKEN` 的 BuildKit secret。
- 变更内容：网关接入共享 `HttpResponseModule`；限流、网关初始化和下游不可用响应统一为 HTTP 200，并通过 `{ data, code, message, timestamp }` 的数字 `code` 表达业务结果；构建时在临时鉴权环境查询固定版本的 GitHub Packages tarball 地址并继续冻结锁文件安装，Token 和下载地址不写入仓库或最终镜像层。
- 机器侧操作：无需修改服务器 `.env`、Nacos 或端口；由 Actions 重新构建并滚动部署网关镜像。

### 验证

```bash
yarn build
docker build --secret id=github_token,env=NODE_AUTH_TOKEN -t chat-web-gateway-service:response-test .
curl -fsS http://127.0.0.1:3999/health/live
```

### 回滚

- 回滚到上一版网关镜像；无需回滚数据库、Nacos、端口或服务器环境变量。

## 2026-08-17：Gateway 双机器部署与 Company Runner 安装

- 影响范围：Company、Home。
- 关联版本：`main` 提交及镜像 `9d98e9827abc68aa130f92c71f5f14a1bdd01dca`。
- 容器与端口：`chat-web-gateway-service`，宿主机 `3999`，容器 `3999`。
- 部署目录：`/opt/chat-web-gateway-service`。
- Docker 网络：`chat-web-infrastructure`。
- Nacos：Data ID `chat-web-gateway-service.yaml`，Group `DEFAULT_GROUP`，Namespace 名称 `chat-web-service`。

### 变更内容

- Gateway 已在 Home、Company 完成同一 SHA 镜像部署。
- Company Nacos 已创建 Gateway 配置，并配置 `/api/account/**` 到 `chat-web-account-service`。
- Company 安装独立 Gateway Runner，目录 `/opt/actions-runner-gateway-company`，服务名 `actions.runner.Wlisfes-chat-web-gateway-service.chat-server-company-gateway.service`。
- Windows 计划任务 `Chat Web GitHub Runner Company` 改为隐藏 PowerShell 包装，保持 WSL 长期运行且不弹窗口。
- 仓库中的 Nacos Namespace 示例与 Company 当前 `chat-web-service` Namespace 对齐；Home 必须核对其本机 Namespace ID。

### 机器侧状态与动作

- Company：Gateway Runner、Nacos 配置、容器和转发链路均已验证。
- Home：部署已成功；同步仓库改动后，确认 `/opt/chat-web-gateway-service/.env` 仍指向 Home 本机的 `chat-web-service` Namespace，并确认相同 Data ID 已存在。
- 不同仓库的 Runner 必须使用独立目录和各自仓库生成的临时注册 Token。

### 验证

```bash
docker inspect chat-web-gateway-service --format '{{.Config.Image}} {{.State.Health.Status}}'
curl -fsS http://127.0.0.1:3999/health
curl -fsS http://127.0.0.1:3999/api/account/health
```

正常结果：Gateway 为 `healthy`，自身健康检查和 Account 转发都返回 HTTP 200。

### 回滚

- Actions 部署脚本会在健康检查失败时自动恢复部署前镜像。
- 手动恢复时，将 `/opt/chat-web-gateway-service/compose.yml` 的 `IMAGE` 指向上一条已验证 SHA 后执行 `docker compose up -d --no-deps gateway-service`。
- Nacos 路由配置异常时，恢复上一版 `chat-web-gateway-service.yaml`，不要删除 Account 服务容器。

## 2026-08-29：开发数据库域名入口

- 影响范围：云端 Nginx、WireGuard 到本机 MySQL 的 TCP 转发。
- 变更内容：云端 Nginx 新增 `chat-mysql.lisfes.cn:13306` TCP 入口，经 WireGuard 转发到本机 Docker MySQL `10.66.0.2:3306`；开发电脑无需安装 WireGuard。
- 安全要求：阿里云安全组仅允许受信任的开发电脑公网 IP 访问 `13306`，MySQL 使用独立开发账号，不使用 `root`。
- 验证：`Test-NetConnection chat-mysql.lisfes.cn -Port 13306`，再使用 MySQL 客户端登录。
- 回滚：删除云端 Nginx `stream` 中的 `13306` 服务并移除 Compose 的 `13306:13306` 端口映射。

## 2026-08-29：开发数据库账号命名

- 变更内容：远程开发数据库账号统一使用 `chat`，保留原有开发密码和业务数据库权限，并移除 `chat_dev` 账号。
- 验证：通过 `chat-mysql.lisfes.cn:13306` 使用 `chat` 账号执行 `SELECT 1` 成功。

## 记录模板

```markdown
## YYYY-MM-DD：变更标题

- 影响范围：Company / Home / 全部。
- 关联版本：分支、提交 SHA、镜像 SHA。
- 变更内容：
- 机器侧操作：
- 验证：
- 回滚：
```
# 2026-09-06：补齐账号认证历史路径路由

- 变更内容：Gateway Nacos 追加 `/api/account/auth/**` 到独立 Auth 服务的兼容路由并剥离前缀，保证现有管理端验证码和登录请求继续可用；统一 `/api/auth/**` 路径保持不变。
- 影响机器：`chat-home-server`；不修改既有认证凭据、业务路由及注释。
## 2026-09-14：允许 WireGuard 访问本地 Account 注册端口

- 变更内容：本机防火墙脚本将 Account 服务端口 `5010` 加入 `chat-web-home` WireGuard 入站白名单，使云端 Gateway 能访问注册为 `10.66.0.2:5010` 的本地 Account 实例。
- 机器侧操作：WireGuard 隧道建立后，以管理员运行 `allow-wireguard-infrastructure.ps1`；确认 Account 监听 `0.0.0.0:5010`，再从云端执行 `nc -vz 10.66.0.2 5010`。
- 回滚方法：从脚本 `$ports` 移除 `5010` 并重新运行脚本；同时将本地 Account 的 `NACOS_REGISTER_IP` 注释掉并重启服务。

### 本机部署网络边界

- GitHub 托管任务负责源码检出、验证、镜像构建和部署文件编码，构建状态保留在 GitHub Actions。
- `chat-home-server` 自托管部署任务禁止使用 `actions/checkout`，也不得从 `codeload.github.com` 下载源码或 Action。
- 本机部署任务只接收 GitHub 构建任务输出的镜像引用和部署文件内容，然后从 GHCR 拉取镜像并执行本机 Docker 部署。
- 本机任务权限固定为 `contents: none`、`packages: read`，避免 Actions 为读取仓库隐式准备源码。
