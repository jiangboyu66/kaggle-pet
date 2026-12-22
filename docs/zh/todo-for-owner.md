# 需要你亲手做的事（照做清单）

更新于 2026-12-22 晚。这里只列必须由你本人做的事：注册、接受条款、联系别人、处理视频、提交。每一项都写了做到什么算完成。按钮名称是我根据通用流程写的，Kaggle 和 YouTube 的界面我没有逐个核对，以页面实际显示为准。

顺序按“越早做越值”排。前三项加起来不到一小时。

## 1. 自己把演示走一遍（10 分钟）

1. 用无痕窗口打开 https://jiangboyu66.github.io/kaggle-pet/ 。
2. 点上方的 **Bills and ledger**，点 **Add a vet bill**，随便填一张账单，点 **Put the bill on file**。它会出现在 **Bills waiting to be checked** 里。勾上三个核对项，在 **Your name** 里填一个和救助人不同的名字，点 **Verify: open for gifts**。
3. 点上方的 **Who to ask**，点 **Load demo donor file**，再点 **Add a donor by hand**，填一个名字，保留默认的三笔捐款，点 **Save donor**。
4. 在高亮的那一行点 **Create appeal**，选你刚才那张账单，点 **Create link**，再点 **Open as the donor**。
5. 选金额，点 **Give**，再点 **Simulate: payment succeeded**。
6. 回到 **Bills and ledger**，点 **Verify the chain**，再点你那张账单上的 **Record payout**。
7. 用手机再走一遍第 3 到第 5 步。

**完成标准：** 两边都走通。哪里看不懂、哪里卡住，原话告诉我，我来改。

## 2. 去论坛看官方有没有新答复（5 分钟）

打开 https://www.kaggle.com/competitions/petfinder-ai-fur-good/discussion ，按时间排序，看主办方（Mongrel Jedi、Martyna Plomecka）的帖子和回复。重点留意：

- 提交格式或字数规则有没有变化；
- 对“外部数据”和“模拟支付”有没有新的限制；
- 视频是否必须设为公开，是否必须有人声；
- 有没有官方 FAQ 发布。

另外建议你在欢迎帖下面问主办方一个问题（由你发，我不代发）。它直接决定我们的收入测算站不站得住：

> When PetFinder.my re-contacts past donors today, roughly what share respond with a gift, and what is a typical gift size? Even a rough range would help entrants size their estimates.

**完成标准：** 把和我们有关的答复贴给我，或者告诉我“没有新的”。

## 3. 把 Notebook 放到 Kaggle 上跑一遍（20 到 30 分钟）

Notebook 我在本机完整跑过两遍，输出逐字一致，但**还没有在 Kaggle 上跑过**。这一步必须你登录后做。

1. 在 Kaggle 新建 Notebook，用导入功能（File，Import Notebook）导入仓库里的 `notebook/second_gift_model.ipynb`。
2. 在右侧设置里把 **Internet** 打开。需要账号做过手机验证。
3. 点 **Save Version**，选 **Save & Run All**。本机跑一遍约 5 分钟，Kaggle 上可能慢一些。
4. 跑完后打开这个版本，确认最后一格的输出里有 `same model: True`，并且全篇没有红色报错。
5. 把 Notebook 设为公开（Share，Public）。

Notebook 会自己下载两份公开数据：KDD Cup 1998（约 75 MB，来自 kdd.ics.uci.edu）和 Karlan 与 List 2007（约 5 MB）。如果下载失败：

- **KDD Cup 1998 下不动：** 在 Kaggle Datasets 里搜 “KDD Cup 1998”，找一份公开的、里面有 `cup98LRN.txt`、`cup98VAL.txt`、`valtargt.txt` 三个文件的数据集，用 Add Input 挂到 Notebook 上，再跑一次。Notebook 按文件名找，放在哪个目录都行。
- **Karlan 与 List 下不动：** 打开 https://doi.org/10.7910/DVN/27853 ，下载 “AER merged”，格式选原始的 Stata 格式（网站会先让你填一张简短的登记表）。把它上传成你自己的 Kaggle 数据集（许可选 CC0），挂到 Notebook 上。Notebook 按文件内容识别，文件叫什么名字都行。

**完成标准：** 一个公开的 Kaggle Notebook 链接，最新版本从头跑到尾没有报错。把链接和任何报错原文发给我。

## 4. 处理视频并上传 YouTube（20 分钟到 1 小时）

评审第一步只看视频，按“是否清楚展示了一个能用的系统”选出前 100 份，其余的不再打分。2026-12-22 已经有 162 份提交，所以这一步不能省。

我已经做好一段录屏 `walkthrough.mp4`（对话里发给你了）：2 分 54 秒，1080p，没有声音，画面下方带英文字幕。画面里产品的每一步都是真实浏览器在点真实页面，不是做出来的动画。你有三种用法，按我的推荐排序：

- **配上你自己的声音（推荐，约 40 分钟）。** 用任何能给视频录旁白的软件打开 `walkthrough.mp4`（例如 Windows 11 自带的 Clipchamp，我没有在你的电脑上验证过），字幕出现时把那一句念出来。逐句的时间在 `docs/video-script.md`。导出 1080p，确认时长仍在 3 分钟以内。
- **原样上传（5 分钟）。** 字幕本身已经把问题、付款人、资金去向、验证结果、成本和局限讲完。
- **自己重新录。** 按 `docs/video-script.md` 最后一节做。

需要你知道的一点：录屏用的是和线上演示相同的文件，但在我这边本地打开，所以画面里那条募捐链接以 `127.0.0.1` 开头。片尾写明了这一点。

另一点：从对话里下载的 `walkthrough.mp4` 带有一段内容凭证（C2PA 标签），写明文件由 Claude 提供。画面和声音没有被改动。这和 `docs/ai-use.md` 里的说明一致，不需要处理。

上传 YouTube 后，在无痕窗口和手机上各确认一次能播放。公开还是不公开列出，按论坛的官方要求；没有说明就设为公开。

**完成标准：** 一个不登录也能看的 YouTube 链接，时长不超过 3 分钟。

## 5. 提交 Kaggle Writeup（30 分钟）

1. 在比赛页面新建 Writeup，把 `docs/writeup.md` 的正文贴进去。我的计数是 1,475 词（只数含字母或数字的词），上限 1,500。**Kaggle 自己的计数可能不一样**，贴完看它显示多少，超了告诉我删哪里。
2. 把开头的 Demo 和 Code 链接留着，再加上 Notebook 链接和视频链接。
3. 封面用 `docs/media/cover.png`。截图用 `docs/media/screenshot-1` 到 `screenshot-8`，图表用 `docs/media/value_per_1000_asks.png` 和 `second_organisation.png`。
4. 把第 3 项的公开 Notebook 挂到 Writeup 上。
5. 不要上传任何含密钥的附件。我们的演示不需要评委账号，所以没有要单独共享的私有 Notebook。
6. 提交后刷新页面，确认状态是“已提交”而不是草稿。之后每改一次都再确认一遍。

提交前先回复我“合并”，我把代码合进 `main`。评委打开仓库首页看到的是 `main`，现在那里只有许可证。

**完成标准：** Writeup 状态为已提交。任务说明里定的节奏是 2027-02-15 前先交保底版，2027-02-25 定稿。

## 6. 发 KDD Cup 1998 的使用通知邮件（10 分钟，提交之后发）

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

## 7. 找 5 个没见过产品的人试用（每人 15 分钟）

任务说明要求至少 5 人。没做之前，Writeup 里只能写“未做用户测试”。

给每个人同一段话，不要解释产品：

> 你是一家动物救助站的志愿者，手里有一份以前捐过款的人的名单。请用这个网站决定这个月联系谁，并给其中一个人发一条募捐链接。然后假装你是那位捐款人，把钱付了。最后告诉我：这笔钱现在在哪？

对每个人记下：

| 记什么 | 怎么记 |
|---|---|
| 第一次卡住是在哪一步 | 页面和按钮的名字 |
| 卡了多久，最后怎么过去的 | 秒数，自己找到的还是你提示的 |
| 有没有误解某个词或数字 | 他的原话 |
| 走完全程用了多久 | 分钟 |
| 他觉得这个东西是干什么的 | 让他用一句话说 |

**完成标准：** 5 份记录发给我。我修完后请其中 2 个人再试一次。

## 8. 找真实的救助人、收容所或捐赠人聊一聊（最能提分的一项）

提纲在 `docs/gate1/interview-guide.md`。影响力这一项占 30 分，三位评委是公益机构负责人。两次模拟评委都把这一项打在 2 档（满档 4），理由相同：没有任何来自马来西亚用户的证据。只要有两三次真实访谈，“付钱的理由真实”这一条就有了依据。引用任何机构或个人的话之前，要先拿到对方的书面同意。

## 9. 两个要你拍板的决定

**是否合并到 main。** 见第 5 项。回复“合并”即可。

**是否加一个真正的服务器和支付商的测试环境。** 决策卡已经发给你。现在的演示全部在浏览器里运行，签名密钥也在浏览器里，所以防刷和账本只是演示，Writeup 里如实写了。要让“资金路径”和“防滥用”更可信，需要：

- 一个 Cloudflare 账号（免费档够用），把账本和签名放到服务器上；
- 一个支付商的沙箱账号（例如 Billplz 或 HitPay 的测试环境），把模拟支付换成支付商自己的测试支付。

两样都要你注册并接受条款，都不花钱。我估计各需要一到两天开发。我的建议是做，因为影响力和功能两项合计 50 分，而这是目前最能提分的工程项。

## 10. 还没核实、需要你帮忙看一眼的事

- **WhatsApp 消息单价。** 我用的是 RM 0.35 一条（第三方转述 Meta 2026-10-01 起的马来西亚价目）。Meta 自己的价目表我读不到分国家的数字。请在 Meta 的 WhatsApp Business 定价页下载价目表核对一下马来西亚的 Marketing 单价。
- **WhatsApp 能不能给老捐赠人发募捐消息。** Meta 对营销类消息有“对方事先同意”的要求，具体怎么算我没有核实。演示默认用电子邮件，所以不影响现在的结论。
- **Kaggle 能不能连上 kdd.ics.uci.edu 和 GitHub。** 第 3 项跑一次就知道。
- **仓库里的内部笔记是公开的。** `PROJECT.md`、这份清单和 `docs/gate1/` 评委都能看到，里面有模拟评委的分数和我们自己认的短板。内容都是实话，我建议保留；你不想公开就告诉我。

## 上线真实募捐之前（不是比赛要求）

`docs/handover.md` 的 C 部分列了要请马来西亚当地专业人士确认的问题：公开募捐许可、个人数据保护法（PDPA）、消息营销规则、免税收据、支付商的身份核验、直接付款给诊所的记账要求、多出的捐款怎么处理、平台小费怎么入账。这些我不下结论。
