# 部署服务端（照做步骤）

更新于 2026-12-23。做完这一页，在线演示就从“全部在浏览器里模拟”变成“链接由服务器签名、付款由服务器记账、电脑和手机看到同一本账”。全程免费，不需要绑卡。

**状态（2027-01-01 12:10）：** 线上是 1.0.5（你 1 月 1 日中午前部署的），和仓库里的一致，不用再部署。我核对过：自检 32 项、公开页面对线上服务器的跨设备全流程、监控 11 项都通过。下面是 12-24 16:40 的状态。 第一节已经做完。服务器在 `https://second-gift.second-gift.workers.dev`，在线演示已切到服务端模式。**线上是 1.0.4（你 12 月 24 日 16:09 部署的），和仓库里的一致。** 1.0.4 是按复测报告改的：同一人只出一个链接由数据库保证、每个链接单独答复、答复丢失后能找回、超募的捐款整笔留给下一张账单、已拨付或已留存的捐款拒绝退款。部署后我核对过：自检 32 项在线上连跑 3 次都通过（其中 12 项是这次新加的，专门核对上面这些规则），公开页面对线上服务器的跨设备全流程 2 次都通过、没有跳过的步骤，监控没有提醒。以后服务端再有改动，五条命令在[照做清单](todo-for-owner.md)第 1 项。下面的步骤留作记录。

哪些我验证过、哪些没有：

- 服务端代码我在 Cloudflare 官方的本地运行环境里完整测过（现在是 194 项单元测试，外加真实浏览器跨设备全流程）。
- 线上服务器我在 2026-12-23 测过。凌晨的 1.0.0：健康检查正常，公开页面对线上服务器的跨设备全流程每一步通过，自检脚本 20 项过了 16 项，没过的 4 项是同一个原因，已在 1.0.1 修好。你在下午 15:44 前后重新部署到 1.0.2 之后：自检 20 项全过；跨设备全流程 7 分钟内连跑 5 次全部通过，之后当天每次改动页面后再跑也都通过。12 月 24 日 07:45 你部署 1.0.3 之后：自检 20 项全过，跨设备全流程 4 次都通过。16:09 你部署 1.0.4 之后：见上面的“状态”。
- **真正部署到 Cloudflare 这一步我做不了**，因为要用你的账号。下面的命令来自 Cloudflare 官方文档；你实际遇到的两处提问（子域名、在错误目录里运行）已经写进步骤里。
- Billplz 沙箱的接入代码通过了 Billplz 官方文档里的三组签名样例，但**还没有连过真正的 Billplz 沙箱**。

## 一、部署到 Cloudflare（约 15 分钟）

**如果你不是这个演示的负责人**，而是想把服务端部署到自己的 Cloudflare 账号：先删掉 `server/wrangler.jsonc` 里 `database_id` 那一行（它指向公开演示的数据库，在负责人的账号里），部署工具会为你新建一个数据库并把新编号写回去。

**准备：** 电脑上要有 Git 和 Node.js 22 或更新的版本。在 PowerShell 里输入 `node -v` 能看到版本号；低于 22 就先到 nodejs.org 装最新的 LTS 版。

**1. 下载代码并安装部署工具**

```powershell
git clone https://github.com/jiangboyu66/kaggle-pet.git
cd kaggle-pet/server
npm install
```

**2. 登录 Cloudflare**

```powershell
npx wrangler login
```

它会打开浏览器。没有账号就在那个页面注册（免费档即可），然后点允许。注册和接受条款由你本人完成。

**3. 部署**

先确认命令提示符的结尾是 `\server>`，也就是你在 `kaggle-pet` 里面的 `server` 目录中。然后运行：

```powershell
npx wrangler deploy
```

第一次部署时它可能会问两件事：是否为这个项目新建数据库（答是），以及给你的账号起一个 `workers.dev` 子域名。问子域名时**只输入一个名字**（小写字母、数字、连字符，例如你的 GitHub 用户名），不要输入 `https://` 或整个网址，其余部分由 Cloudflare 自动拼上。这个名字之后会出现在网址里。结束时它会打印一行网址，以 `https://second-gift.` 开头，以 `.workers.dev` 结尾，中间那一段是你账号的子域名。**把这一整行复制下来**，后面两步都要用。

`https://second-gift.workers.dev`（中间没有子域名）不是任何人的服务器。找不到那一行时有两个办法：

- 再运行一次 `npx wrangler deploy`。重复部署不会新建数据库，结束时会再打印一次网址。
- 在 Cloudflare 后台依次打开 Workers & Pages、`second-gift`、Settings、Domains & Routes，看 `workers.dev` 那一行（菜单名来自 Cloudflare 文档，以你屏幕上的为准）。

**4. 设置签名密钥**

先生成一串随机字符，再把它交给 Cloudflare 保管：

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
npx wrangler secret put SIGNING_SECRET
```

第二条命令会让你输入值，把第一条命令打印出的那串字符粘贴进去回车（粘贴时屏幕上不显示，是正常的）。**这串字符不要发给我，不要放进仓库、截图或视频。** 它只存在 Cloudflare 里。

**5. 自检**

```powershell
cd ..
node scripts/check-server.mjs https://second-gift.你的子域名.workers.dev
```

回车之前，把命令里的网址整个换成第 3 步复制的那一行。照原样粘贴的话，脚本会提示网址里还留着占位的字。

它会新建一个演示空间，走一遍完整流程（改过的链接、伪造的到账通知、同时点 6 次支付、拨付），再核对 1.0.4 带来的几条规则（已拨付的捐款不能点一下就退款、同一人同时来两个请求只出一个链接、同一个请求重发拿回同一个链接、超募的捐款整笔留存），最后把这个空间删掉。一共 32 行，每一行都应该以 `ok` 开头，最后一行写着全部通过。每跑一次大约在服务器上写 160 行。服务器要是比仓库旧，后面几项会失败，脚本会提示重新部署。（这一步在 2026-12-23 你第一次部署时是 20 项；12 项是 12 月 24 日加的。）

**6. 把两样东西发给我**

- 第 3 步打印的那一整行网址；
- `database_id` 那一行。在 `kaggle-pet` 目录运行 `findstr database_id server\wrangler.jsonc` 就能打印出来（部署工具新建数据库后自动把它写进这个文件。它是编号，不是密钥，可以公开）。如果没有输出，到 `server` 目录运行 `npx wrangler d1 list`，把 `second-gift` 那一行发给我。

收到后我会把网址写进 `site/config.js` 并重新发布，在线演示就切到服务端模式。我还需要你在弹出的授权卡上允许我的环境访问这个网址，这样我才能对着线上的服务器再跑一遍全流程测试并重拍录屏。（2026-12-23 这些都已做完。）

**完成标准：** 第 5 步全部是 `ok`，网址和 `database_id` 已发给我。

**如果卡住：** 把终端里的原文贴给我。常见情况：

- 第 3 步它问 “What do you want to name your Worker” 或 “What framework is your application using”：你不在 `server` 目录里。部署工具在没有配置文件的目录里会想把整个目录当成一个新网站来建。按 Ctrl+C 取消，`cd` 进 `server` 目录再运行。按 Cloudflare 的文档，它在你确认之前不会改动任何文件。
- 第 5 步显示 `Could not reach … (ENOTFOUND)`：网址不对，最常见的是少了中间的子域名。按第 3 步的办法找到完整网址。子域名是刚起的话，也可能要等几分钟才生效。
- 第 5 步显示 `answered …, but not as a Second Gift server`：网址指向了别的东西，对照第 3 步的那一行。
- 第 5 步显示 `error 1010`：Cloudflare 把这个脚本当成了机器人。浏览器不受影响，把原文贴给我。
- 第 5 步第二行显示 `FAIL the signing secret is set`：第 4 步没成功，重做一次。
- 第 5 步第三行显示 `FAIL browsers on https://jiangboyu66.github.io may call it`：告诉我，是配置文件里的站点地址要改。

## 二、Billplz 沙箱（可选，约 15 分钟）

做了这一步，募捐人可以在 “Bills and ledger” 页把支付方式从“模拟银行”换成 “Billplz sandbox”，捐赠人的付款会走 Billplz 自己的测试环境。用的仍然是测试资金，不连真实银行，没有钱流动。

不做也不影响提交：默认的模拟银行已经由服务器签名和记账。

1. 打开 https://www.billplz-sandbox.com 注册一个**沙箱**账号。沙箱和正式环境是两套账号，我们的服务器只会连沙箱。如果它要求你提交公司资料或等待审核而你没有，就跳过这一节。
2. 在沙箱后台新建一个 Collection，记下它的 Collection ID。
3. 在账号的设置页找到 API Secret Key 和 XSignature Key（XSignature 可能需要先启用）。
4. 回到 `kaggle-pet/server` 目录，依次运行下面三条命令，每条都会让你粘贴对应的值：

```powershell
npx wrangler secret put BILLPLZ_API_KEY
npx wrangler secret put BILLPLZ_COLLECTION_ID
npx wrangler secret put BILLPLZ_X_SIGNATURE_KEY
```

5. 再跑一次第一节的第 5 步。输出里 `providers:` 那一行应该多出 `billplz-sandbox`。
6. 自己试一笔：在在线演示的 “Bills and ledger” 页选 “Billplz sandbox”，回到 “Who to ask” 建一条募捐链接，以捐赠人身份付款。页面会把你带到 Billplz 沙箱的付款页，按它的提示选测试银行完成付款，然后会跳回我们的页面。

**完成标准：** 跳回后页面显示这笔捐款已入账，“Bills and ledger” 页的账本里有对应的三行（pledged、paid、assigned）。无论成功还是失败，把你看到的告诉我；失败的话把页面上的原文贴给我。

这三个值同样**不要发给我**，也不要出现在仓库、截图或视频里。

## 三、以后想退回纯浏览器模式

告诉我一声，我把 `site/config.js` 里的 `SERVER` 清空再发布一次即可。服务器可以留着，免费档不会产生费用：每天的免费额度用完时请求会失败到第二天早上 8 点（马来西亚时间），页面会显示 “Not connected”，不会显示任何虚假的入账。访客这时可以在那条提示里自己选择改用纯浏览器演示，12 小时后自动失效。
