# 3 分钟视频分镜（关卡 1 草稿）

> **这是关卡 1 的草稿，已被 `docs/video-script.md` 取代。** 录视频请用后者，里面的数字是最终实验的结果。

旁白用英文，画面全部是产品真实运行的录屏，不加特效。括号里的中文是给你的拍摄说明。数字是关卡 1 的基线结果，关卡 3 做实模型后要更新。

| 时间 | 画面 | 旁白（英文） |
|---|---|---|
| 0:00–0:20 | （一张静态图：一张兽医账单，旁边是一份捐赠记录表） | Most rescuers in Malaysia pay vet bills out of their own pocket. PetFinder.my already has a list of people who cared enough to give once. Asking all of them again costs money and goodwill. Asking the wrong ones raises almost nothing. Second Gift tells a rescue group who to ask, how much to ask for, and sends the money to a named vet bill. |
| 0:20–0:45 | （打开在线 Demo，点"Load demo donor file"，列表出现：每人一行，显示"Ask / Skip"、预期捐款、建议金额、支付通道） | A fundraiser loads the gift log they already have: donor, date, amount. Nothing else. The model runs in the browser. For each past donor it estimates the chance of a gift and its size, and keeps only the people worth a message. |
| 0:45–1:05 | （点"Add a donor"，现场输入一个新的人：三笔捐款 RM20、RM20、RM50，最近一笔在 14 个月前。分数、建议金额立刻变化。再把最近一笔改成 3 个月前，结果再变） | Here is a donor the system has never seen. Three gifts, the last one fourteen months ago. It suggests asking for fifty ringgit by DuitNow QR, because a bank-transfer fee would eat a tenth of a small gift. |
| 1:05–1:35 | （点"Create appeal"，切到手机尺寸的捐赠人页面：一只动物、一张账单、还差多少、三个金额按钮。页面顶部有"DEMO: no real money moves"横幅。选金额，扫沙箱二维码，出现收据） | The donor gets a personal link to one animal and one bill. They pick an amount and pay. This checkout is a sandbox: no real money moves, and the page says so. |
| 1:35–1:55 | （切到账本页：同一笔钱依次出现 pledged、paid、allocated、disbursed 四条记录。连点两次支付按钮，账本只多一条。切到救助人页面，账单余额减少） | Every step is a new line in an append-only ledger. Paying twice by accident creates one payment, not two. The rescuer sees the bill go down and where the money went. |
| 1:55–2:30 | （切到 Kaggle Notebook 的一张柱状图：每 1,000 次请求筹到的金额，从左到右是分类模型、随机、RFM、最强规则、我们的模型，带误差线） | We validated the model on real donations, not synthetic ones: 191,779 lapsed donors of a US charity, trained on half and tested on the other half. The obvious model, "who is most likely to give", raised less than picking people at random, because likely givers give little. Ranking by expected gift raised about 45 percent more than random and 13 percent more than the usual RFM score. Against the best single rule the gain is 5 to 7 percent, so the app falls back to that rule whenever the model fails to beat it on a group's own data. A bigger model scored higher only by using US census fields no Malaysian shelter has, so we removed it. |
| 2:30–2:50 | （成本表：三档情形，托管加推理为 0；手续费对比 FPX 与 DuitNow QR） | It is a static site with a model of a few dozen numbers, so hosting and inference cost nothing per thousand users. The real cost is payment fees and paid messages, and both are in our numbers. |
| 2:50–3:00 | （局限页，三行字） | Limits: the training data is American and old, payments are simulated, and we have not yet tested this with Malaysian donors. The app retrains on a group's own gift log once it has two thousand asks. |

## 讲得顺不顺

这条线能一口气讲完：问题、谁付钱、新输入、付款、账本、验证、成本、局限。最弱的一段是 1:55 到 2:30，三十五秒里数字太多，录的时候要配合图表逐个指。"比最强规则只多 5% 到 7%"这句我建议保留，三位公益机构评委未必在意，但两位技术评委会追问，主动说比被问出来好。
