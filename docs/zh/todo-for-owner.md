# 需要你亲手做的事（照做清单）

更新于 2026-12-24 凌晨 02:33（吉隆坡时间）。这里只列必须由你本人做的事：注册、登录、接受条款、联系别人、处理视频、提交。每一项都写了做到什么算完成。

演示页面上的按钮名称我对照代码核对过。Kaggle、YouTube 和 Cloudflare 的界面我没有逐个核对，以页面实际显示为准。

## 时间表（48 小时从 12 月 22 日 11:33 算起）

| 时间点（吉隆坡时间） | 事情 | 谁做 |
|---|---|---|
| 12 月 23 日 21:33 | 功能冻结，之后只修错（之后又改了两版界面，是按你的要求） | 我 |
| 12 月 24 日 05:33 前，建议 23 日晚上 | 提交一版完整的保底作品（第 5、6、7 项） | 你 |
| 12 月 24 日 11:33 前 | 独立评审（第 8 项），按结果修一轮 | 你发起，我修 |

官方截止时间不变：2027-03-01 07:59（吉隆坡时间）。保底版提交后可以反复修改。

## 现在的状态

- 在线演示：https://jiangboyu66.github.io/kaggle-pet/ 。服务端模式，页脚写明了：账本在你部署的服务器上，电脑上建的募捐链接可以在手机上打开付款。**12 月 24 日凌晨换成了第四版新界面**，最近一次发布是 02:19（见下面“新界面”一段）。
- 服务器：https://second-gift.second-gift.workers.dev ，在你的 Cloudflare 账号里，免费档。你在 12 月 23 日 15:44 前后重新部署过，线上是 1.0.2，和仓库一致。我随后跑了自检（20 项全过）和公开页面对线上服务器的跨设备全流程（当天全部通过，其中 5 次是 7 分钟内连着跑的，确认同一个网络里的人不再互相挡住；换成第三版界面后又跑了 2 次，第四版又跑了 4 次，也都通过）。
- 服务器连不上时，页面顶部会出现红色的 “Not connected”，里面有一个 “use the browser-only demo for now” 的链接。访客点了才会改用纯浏览器演示，页面上下都会写明，12 小时后自动失效，也可以点 “Try the server again” 立刻切回。
- `main` 分支：是你在 12 月 23 日 19:58 的卡片上批准合并的第二版新界面。**第四版只在工作分支和在线演示上，还没有合并**（第三版的卡片因为你要求继续改，已经撤回），所以现在仓库首页的代码和截图比在线演示旧两版。我发了一张卡片问你，你确认后我再合并。
- 自动检查：每次推送代码，GitHub 会在它自己的机器上跑一遍 145 项单元测试和浏览器全流程测试。监控设的是每小时一次，但 GitHub 只按时启动过一次（12 月 23 日 23:49，前 11 个时间点里的 1 个），**而且那一次报了失败，是误报**：`main` 里还是第二版界面，监控拿它的文件清单去查网站，有三个文件网站早就不用了，就当成缺文件。网站当时是好的。监控脚本我已经改好并加了测试，合并进 `main` 之后生效。你那晚可能收到过一封失败邮件，见第 4 项。
- 累计支出：0 美元。

### 新界面（12 月 23 到 24 日，按你的要求做了四版，现在是第四版）

第三版之后你说列表的形式还是不够美观，给了两个网站让我学它们的交互。第四版保留第三版的大照片和配色，改的是列表和用法：

- **名单从表格变成卡片。** 每个人一张：上面是这笔捐款会帮到的动物，圆圈里是姓名首字母（没有编造任何人的照片），下面四行信息都是数字在前，最后是建议金额和按钮。最该联系的三个人放大，其余的可以左右滑动。上面有带人数的分类（全部、要联系、以后、不打扰）和搜索框，想逐行对比就点 **Table** 切回表格。
- **设置变成一屏一个问题。** 四个小步骤：捐赠流水、人数、怎么发消息、怎么排序。点一个答案就自动进下一题，左边的照片跟着换。答案已经预先填好，所以名单一打开就在。
- **账本按捐款看。** 每笔捐款一张卡片，承诺、已付、已分配、已到诊所四步走到哪一步一眼能看到。点 **Line by line** 看原来的逐行账本。
- **数字圆圈。** 每页最重要的几个数字放在黄色圆圈下面，滚动到那里时从零数上去。
- **菜单。** 鼠标移到菜单上会展开一块大面板，列出这一页里有什么；手机上是一个圆按钮。

学的是用法和排法。两个网站的名称、标志、照片、图标、字体、文字、数字和品牌色都没有用，代码是自己写的。宠物食品公司的品种选择器我从头走到了结果页；动物救助机构的那个网站要求真人验证，我不能代你点，所以只看到你的截图和页面文字，没有亲手用过它的菜单和卡片。

照片从 11 张变成 15 张，都来自 WordPress 官方照片库，全部是 CC0（公有领域，可以商用，不必署名），作者、网址和校验值记在 `docs/third-party.md`。照片里是别人的宠物和街猫街狗，名字、病情和账单是虚构的，每页页脚都写明了。没有用竞赛数据里的照片。封面、录屏和截图都按第四版重做了，截图从 9 张变成 10 张。

速度我实测了（电脑版 Chrome 里模拟慢手机，不是真手机）。最慢一档（处理器慢 6 倍、400 kbit/s）下，捐赠人页面 2.3 秒先出文字、8.2 秒可以点捐款；第三版是 2.2 秒和 8.3 秒。中间一档还是 0.7 秒和 3.0 秒。代价在机构用的首页：四个小步骤各带一张照片，首页多了 130 KB。

**我没法替你验证的：** 真手机、Safari，还有你自己的 Windows 电脑上看到的样子。请在自己的电脑和手机上各打开一次；哪里不好看，告诉我是哪一页的哪一块，我照着改。

**想换回去：** 告诉我。第三版是把 `site/` 恢复到提交 `c76aa81` 的样子再发布一次，第二版是 `dfff76c`，第一版是 `73aebcc`，最早的界面是 `1d44f7f`。都是几分钟的事。

## 1. 服务端：已经做完，这里留作记录

你在 12 月 23 日凌晨部署成功（1.0.0），下午 15:44 前后又部署了一次（1.0.2）。1.0.2 修了两个我在线上反复测试时发现的问题：捐赠人打开链接和付款之间换了网络时，捐款会被留给人工审核；同一个网络里的人共用限流额度，几个人一起试会互相挡住。两个问题我都在线上确认修好了。

以后服务端代码再有更新，在命令行里依次运行这五条就行（第一条换成你电脑上仓库所在的文件夹）：

```
cd %USERPROFILE%\Desktop\kaggle-pet\kaggle-pet
git checkout -- server/wrangler.jsonc
git pull
cd server
npx wrangler deploy
```

第二条是丢掉部署工具在你电脑上对配置文件的改动，仓库里的配置已经带着同一个数据库编号，不会丢东西。签名密钥不用重设。部署完打开 https://second-gift.second-gift.workers.dev/api/health ，里面的 `version` 应该和仓库 `server/package.json` 里的一致。

Billplz 沙箱是 [`deploy-server.md`](deploy-server.md) 里可选的第二节。时间紧就先不做，Writeup 里已经如实写明它还没有连过真正的沙箱。

### 可选：把 Cloudflare 后台的用量数字发给我（5 分钟）

我看不到你的 Cloudflare 后台，所以成本测算里“Cloudflare 自己统计的请求数、数据库读写行数和处理器时间”这几项现在写的是“未测”。你如果愿意，登录后台后：

1. 进 Workers & Pages，点 `second-gift`，看 Metrics（指标）里今天的请求数（Requests）和处理器时间（CPU Time）的中位数。
2. 进 D1，点 `second-gift`，看今天读取和写入的行数（Rows read、Rows written）。

把这四个数字发给我就行，不要截到账号邮箱。菜单名称来自 Cloudflare 的文档，以你屏幕上的为准。

## 2. 自己把演示走一遍（10 分钟）

1. 用无痕窗口打开 https://jiangboyu66.github.io/kaggle-pet/ 。第一屏已经有 120 位虚构捐赠人，其中 25 人被选中。
2. 点 **Add a donor by hand**，填一个名字，保留默认的三笔捐款，“Has this person agreed to hear from you?” 选 **Yes**，点 **Save donor**。页面会写出谁新入选、谁退出和原因，旁边是“最大单笔优先”这条规则会选谁。
3. 把 **How many people can you ask?** 从 25 改成 15，看它写出谁不再被联系。
4. 在高亮的那一行点 **Create appeal**，选一张账单，点 **Create link**，再点 **Open as the donor**。
5. 选金额，点 **Give RM …**，再点 **Simulate: payment succeeded**。两个按钮都可以试着连点两次。
6. 在收据页展开 **For reviewers: test the safeguards**，把两个测试按钮各点一次：重复送达的付款通知只算一次，伪造的通知被拒绝。
7. 回到 **Bills and ledger**，点 **Verify the chain**，再点那张账单上的 **Record payout of RM … to the clinic**。
8. 想看账单核验：点 **Add a vet bill**，随便填一张，点 **Put the bill on file**。它出现在 **Bills waiting to be checked** 里。勾上三个核对项，在 **Your name** 里填一个和救助人不同的名字，点 **Verify: open for gifts**。
9. 用手机试一次：在电脑上点 **Create link** 后，把对话框里的链接发到手机上打开，在手机上付款。电脑上的页面几秒内会显示这笔捐款，不用刷新。
10. 页脚的 **Reset the demo** 可以随时回到初始状态。

**完成标准：** 走通。哪里看不懂、哪里卡住，原话告诉我，我来改。

## 3. 去论坛看官方有没有新答复（5 分钟，每进入一个新阶段都看一次）

打开 https://www.kaggle.com/competitions/petfinder-ai-fur-good/discussion ，按时间排序，看主办方（Mongrel Jedi、Martyna Plomecka）的帖子和回复。我在 12 月 22 日和 23 日清晨（05:05）用浏览器各看过，都没有影响我们的变化，Kaggle 说在准备的 FAQ 还没发布；Kaggle 工作人员答复过“模拟支付可以，标清楚即可”。重点留意：

- 提交格式或字数规则有没有变化；
- 对“外部数据”和“模拟支付”有没有新的限制；
- 视频是否必须设为公开，是否必须有人声；
- 有没有官方 FAQ 发布。

建议你在欢迎帖下面问主办方两个问题（由你发，我不代发）。它们直接决定这个方案站不站得住：

> 1. When PetFinder.my or a shelter re-contacts past donors today, can it tell from its records who agreed to be contacted, and what each person gave before?
> 2. What stops an organisation from simply asking every past donor each time: message cost, staff time, or worry about tiring donors? And roughly what share of the people asked give again?

**完成标准：** 把和我们有关的答复贴给我，或者告诉我“没有新的”。没有人回复时，Writeup 里继续只称“机构评估原型”。

## 4. 合并：第四版新界面等你确认。监控请留意三件小事

你在 12 月 23 日 19:58 的卡片上选了“合并进 main”，我合并的是第二版新界面。第四版我另发了一张卡片问你，你选了我再合并。合并之前，评委打开仓库首页看到的代码和截图是第二版，在线演示是第四版；`main` 里的旧监控脚本也会继续误报“缺三个文件”，合并后就不会了。

监控已经开着，请做三件小事：

1. **看一下邮箱：12 月 23 日 23:49 之后有没有收到 GitHub 发来的 Monitor 运行失败的邮件。** 有，说明通知能送到你，这封邮件本身是误报，不用处理。没有，就打开 GitHub 右上角头像，Settings，Notifications，找到 Actions 那一栏，确认勾着接收失败通知（默认是开的）；已经勾着却没收到，就做第 3 点。
2. 评审期间每周打开一次仓库的 Actions 页面看一眼。GitHub 会在仓库连续 60 天没有新提交时暂停定时任务（暂停前会发邮件提醒），到时点一下 “Enable workflow” 就恢复。
3. **没收到那封邮件的话**，可以试一个办法：在 GitHub 网页上打开 `.github/workflows/monitor.yml`，点铅笔图标，把 `cron: '17 * * * *'` 里的 17 改成 23，直接提交到 `main`。这个文件现在的提交都记在助手名下，GitHub 把失败邮件发给最后改动定时设置的人；你亲手改一次，它就记到你名下了。这是我所知的 GitHub 规则，这次没有打开它的文档核对，办法管不管用也没试过。另外，GitHub 忙的时候会跳过定时任务，所以一天能查上几次就算正常，不要指望每小时都有。

## 5. 把 Notebook 放到 Kaggle 上跑一遍（20 到 30 分钟）

Notebook 我在本机从头执行过，没有报错，用时约 4 分钟，但**还没有在 Kaggle 上跑过**。这一步必须你登录后做。

1. 在 Kaggle 新建 Notebook，用导入功能（File，Import Notebook）导入仓库里的 `notebook/second_gift_model.ipynb`。
2. 在右侧设置里把 **Internet** 打开。需要账号做过手机验证。
3. 点 **Save Version**，选 **Save & Run All**。Kaggle 上可能比本机慢。
4. 跑完后打开这个版本，确认输出里有 `same model: True`，并且全篇没有红色报错。
5. 把 Notebook 设为公开（Share，Public）。

Notebook 会自己下载两份公开数据：KDD Cup 1998（约 75 MB，来自 kdd.ics.uci.edu）和 Karlan 与 List 2007（约 5 MB）。如果下载失败：

- **KDD Cup 1998 下不动：** 在 Kaggle Datasets 里搜 “KDD Cup 1998”，找一份公开的、里面有 `cup98LRN.txt`、`cup98VAL.txt`、`valtargt.txt` 三个文件的数据集，用 Add Input 挂到 Notebook 上，再跑一次。Notebook 按文件名找，放在哪个目录都行。
- **Karlan 与 List 下不动：** 打开 https://doi.org/10.7910/DVN/27853 ，下载 “AER merged”，格式选原始的 Stata 格式（网站会先让你填一张简短的登记表）。把它上传成你自己的 Kaggle 数据集（许可选 CC0），挂到 Notebook 上。Notebook 按文件内容识别，文件叫什么名字都行。文件的校验值在 `docs/third-party.md`。

**完成标准：** 一个公开的 Kaggle Notebook 链接，最新版本从头跑到尾没有报错。把链接和任何报错原文发给我。

## 6. 处理视频并上传 YouTube（20 分钟到 1 小时）

评审第一步只看视频，按“是否清楚展示了一个能用的系统”选出前 100 份，其余的不再打分。12 月 22 日上午有 162 份提交，23 日清晨已经 180 份，所以这一步不能省。

新的录屏 `walkthrough.mp4` 已经做好：2 分 50 秒，1080p，没有声音，画面下方带英文字幕。结构按你指令里的五段：问题和付款人，新输入改变决策，模拟支付（连点两次只记一次、到账净额），强基线和模型输掉的范围，成本和局限。画面里产品的每一步都是真实浏览器在点公开网址上的真实页面，地址栏和募捐链接都是公开地址。你有三种用法，按我的推荐排序：

- **配上你自己的声音（推荐，约 40 分钟）。** 用任何能给视频录旁白的软件打开 `walkthrough.mp4`（例如 Windows 11 自带的 Clipchamp，我没有在你的电脑上验证过），字幕出现时把那一句念出来。逐句的时间和出处在 `docs/video-script.md`。导出 1080p，确认时长仍在 3 分钟以内。
- **原样上传（5 分钟）。** 字幕本身已经把问题、付款人、资金去向、验证结果、成本和局限讲完。
- **自己重新录。** 按 `docs/video-script.md` 最后一节做。

需要你知道的三点：

- 影片第一句是 “The hosts say most rescuers pay vet bills from their own pocket.”。这是对主办方欢迎帖里一句话的转述，不是引用原话。你如果认为这也需要先取得对方同意，告诉我，我改成不提主办方的说法。
- 影片是 12 月 24 日凌晨对着公开网址和你部署的线上服务器拍的（服务端模式）：画面里的募捐链接由服务器签名，账本是服务器上的那一本。每换一版界面都重拍了一次，现在这一版是 02:21 开拍的第四版界面，时长 2 分 50 秒。26 条字幕里只有一条改了几个字，两条换了先后，因为“只用规则会找谁”那一段现在排在名单下面。画面里捐款给的是 Milo（有照片的那张账单），新登记的 Comel 只演示核验。
- 从对话里下载的 `walkthrough.mp4` 带有一段内容凭证（C2PA 标签），写明文件由 Claude 提供。画面和声音没有被改动。这和 `docs/ai-use.md` 里的说明一致，不需要处理。

上传 YouTube 后，在无痕窗口和手机上各确认一次能播放。公开还是不公开列出，按论坛的官方要求；没有说明就设为公开。

**完成标准：** 一个不登录也能看的 YouTube 链接，时长不超过 3 分钟。

## 7. 提交 Kaggle Writeup（30 分钟）

1. 在比赛页面新建 Writeup，把 `docs/writeup.md` 的正文贴进去。我用最严的口径数是 1,499 词，上限 1,500。**Kaggle 自己的计数可能不一样**，贴完看它显示多少，超了告诉我删哪里。
2. 把开头的 Demo 和 Code 链接留着，再加上 Notebook 链接和视频链接。
3. 封面用 `docs/media/cover.png`。截图用 `docs/media/screenshot-1` 到 `screenshot-10`（JPG 文件），图表用 `docs/media/value_per_1000_asks.png`、`every_list_size.png` 和 `second_organisation.png`。
4. 把第 5 项的公开 Notebook 挂到 Writeup 上。
5. 不要上传任何含密钥的附件，附件会自动公开。我们的演示不需要评委账号，所以没有要单独共享的私有 Notebook。
6. 提交后刷新页面，确认状态是“已提交”而不是草稿。之后每改一次都再确认一遍。

**完成标准：** Writeup 状态为已提交。

## 8. 发起一次独立评审（15 分钟，保底版提交之后）

提示词在 [`independent-review-prompt.md`](independent-review-prompt.md)。新开一个和本项目无关的会话，把提示词和四个链接贴进去，把它的回答全文发回给我。

之前三次评审是开发这个项目的会话自己发起的，只能算开发方的模拟评审，不能算独立盲评，分数（62.5、63.75、71.25）也只是自评。

**完成标准：** 把评审全文发给我。我按“每小时能提多少分”排序处理。

## 9. 发 KDD Cup 1998 的使用通知邮件（10 分钟，提交之后发）

这份数据的使用条款写在 https://kdd.ics.uci.edu/databases/kddcup98/kddcup98.html 的 Usage Notes 里：用数据做出结果的人要通知页面上列的两位联系人，并附上结果摘要；文章要抄送一份；用于教学时不能说出赞助机构的名字。我们的公开材料里一律写的是“a US national veterans' organisation”。

收件人：那个页面 Usage Notes 里列出的两个邮箱。地址是 1998 年的，很可能退信。退信也请保留，它能证明我们履行过告知义务。

邮件正文（把尖括号里的内容换掉）：

```
Subject: Notification of use of the KDD-CUP-98 data set

Dear KDD-CUP-98 data contacts,

The usage notes of the KDD-CUP-98 data set ask users to notify you when they
produce results from the data. This note does that.

I used the learning and validation sets in an entry for a Kaggle hackathon on
fundraising tools for animal rescue groups in Malaysia ("PetFinder.my - AI Fur
Good"). The data was used only to fit and test a small model that ranks lapsed
donors by the money one ask is expected to bring in (chance of a gift times
size of the gift).

Summary of the final result: on the 96,367 validation donors, asking the top
20% ranked by the model raised USD 1,236 per 1,000 asks (95% interval 1,120 to
1,353), against 1,126 for the best single rule (largest past gift first) and
790 at random. Ranking by the chance of a gift alone was no better than
random. Net of the USD 0.68 cost of a letter, mailing only the donors the
model expects to repay it kept USD 14,675 (95% interval 12,204 to 17,494),
against 10,560 for mailing everyone. The model did not transfer unchanged to
a second organisation's donors, and the write-up says so.

The work does not name the sponsoring organisation; it is described as "a US
national veterans' organisation". The data itself is not redistributed.

Write-up: <Kaggle Writeup link>
Notebook: <Kaggle Notebook link>
Code: https://github.com/jiangboyu66/kaggle-pet

Thank you for making the data available.

<your name>
```

**完成标准：** 邮件已发出。

## 10. 找 5 个没见过产品的人试用（每人 15 分钟）

没做之前，Writeup 里只能写“未做用户测试”。请只让试用的人用演示里的虚构数据，不要输入任何真实捐赠人的资料。

给每个人同一段话，不要解释产品：

> 你是一家动物救助站的志愿者，手里有一份以前捐过款的人的名单。请用这个网站决定这个月联系谁，并给其中一个人发一条募捐链接。然后假装你是那位捐款人，把钱付了。最后告诉我：这笔钱现在在哪？

对每个人记下：

| 记什么 | 怎么记 |
|---|---|
| 第一次卡住是在哪一步 | 页面和按钮的名字 |
| 卡了多久，最后怎么过去的 | 秒数，自己找到的还是你提示的 |
| 有没有误解某个词或数字 | 对方的原话 |
| 走完全程用了多久 | 分钟 |
| 对方觉得这个东西是干什么的 | 请对方用一句话说 |

**完成标准：** 5 份记录发给我。我修完后请其中 2 个人再试一次。

## 11. 找真实的救助人、收容所或捐赠人聊一聊（最能提分的一项）

提纲在 `docs/gate1/interview-guide.md`，开头就是第 3 项里那两个问题。影响力这一项占 30 分，三位评委是公益机构负责人。三次开发方模拟评审都指出这一项的同一个短板：没有任何来自马来西亚用户的证据。只要有两三次真实访谈，“付钱的理由真实”这一条就有了依据。引用任何机构或个人的话之前，要先由你拿到对方的书面同意。

## 12. 还没核实、需要你帮忙看一眼的事

- **WhatsApp 消息单价。** 我用的是 RM 0.35 一条（第三方转述 Meta 2026-10-01 起的马来西亚价目）。Meta 自己的价目表我读不到分国家的数字。请在 Meta 的 WhatsApp Business 定价页下载价目表核对一下马来西亚的 Marketing 单价。
- **WhatsApp 能不能给老捐赠人发募捐消息。** Meta 对营销类消息有“对方事先同意”的要求，具体怎么算我没有核实。演示默认用电子邮件，所以不影响现在的结论。
- **Kaggle 能不能连上 kdd.ics.uci.edu 和 GitHub。** 第 5 项跑一次就知道。
- **在线监控已经开始。** 它随 12 月 23 日 15:39 的合并进了 `main`，合并触发的那次运行通过了。`docs/handover.md` 的 D 部分列了它查什么、谁会收到通知、它什么时候会自己停。失败邮件能不能送到你的邮箱还没有验证过，所以请每周看一眼 Actions 页面。
- **仓库里的内部笔记是公开的。** `PROJECT.md`、这份清单和 `docs/gate1/` 评委都能看到，里面有模拟评审的分数和我们自己认的短板。内容都是实话，我建议保留；你不想公开就告诉我。

## 上线真实募捐之前（不是比赛要求）

`docs/handover.md` 的 C 和 E 部分列了要请马来西亚当地专业人士确认的问题：公开募捐许可、个人数据保护法（PDPA）、消息营销规则、免税收据、支付商的身份核验、直接付款给诊所的记账要求、多出的捐款怎么处理、平台小费怎么入账、数据存放在哪里。这些我不下结论。
