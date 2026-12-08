# fangxin-skills

中文 | [English](./README.en.md)

面向一人公司与 AI 创作者的实战 Agent Skills 套件 + 218 期《一人公司纪实》公开记录。

这里不讲空泛方法论，只沉淀我在一人公司实操中真正跑通的工具流、商业诊断方法与公开复盘（目前已跑到月盈利 1–2 万元，持续更新中）。

**[一键安装](#一键安装) · [包含的技能](#包含的技能) · [加入一人公司交流群](#一人公司交流群与商业授权) · [一人公司纪实（218 期）](#最近更新)**

---

## 关于作者

作者：**方鑫（FangXin）**，一人公司实践者、AI 工具与 Agent Skills 开发者、内容创业者。

- 个人网站：[fxin.cc](https://fxin.cc)
- 自研产品：[Image2.fun](https://image2.fun)
- 公众号 / 抖音：**方鑫三个金**
- 邮箱：[953995271@qq.com](mailto:953995271@qq.com)
- 微信：**`Morigest`**（添加时请备注 `GitHub`）

---

## 一人公司交流群与商业授权

欢迎扫码加入 **一人公司交流群**，一起交流 AI 工具开发、自媒体增长、Agent Skills 实战与一人公司变现：

<p>
  <img src="assets/wechat-group-qr.png" alt="一人公司交流群微信二维码" width="240" />
</p>

> 如群二维码已过 7 天有效期，请直接添加微信 **`Morigest`**（备注 `GitHub`）拉你进群。

### 个人使用与商业授权

- **个人学习与非商业个人工作流**：本仓库内置 Skills 免费使用。
- **商业用途**：凡涉及客户交付、付费产品或服务、企业内部部署、课程打包或市场二次分发，请先联系作者（微信 `Morigest`，备注 `商业授权`，或邮件至 [953995271@qq.com](mailto:953995271@qq.com)）获取明确书面授权。
- 加入作者的**一人公司社群**即可解锁全套自研 Skills 的商用授权；子目录中单独附带开源许可证（如 `skills/geo-doctor/LICENSE` 的 MIT 许可）的模块与第三方组件仍遵循其原有许可协议。

---

## 一键安装

支持 Claude Code、Codex、Antigravity 等兼容 `skills` 规范的 Agent：

```bash
# 安装本仓库全部内置 Skills
npx -y skills add Fangx-AI/fangxin-skills -g --all

# 按需安装单个 Skill
npx -y skills add Fangx-AI/fangxin-skills --skill douyin-account-diagnosis -g
npx -y skills add Fangx-AI/fangxin-skills --skill geo-doctor -g
npx -y skills add Fangx-AI/fangxin-skills --skill xiaodou-skill -g
```

---

## 这个仓库能做什么

1. **抖音账号商业与流量诊断（`douyin-account-diagnosis`）**：基于历史作品数据与逐字稿，用中位数交叉切片、逐字稿逆向画像与变现模式分流，定位账号真底盘、失血点与商业错配，输出止损清单与 7–14 天最小验证启动包。
2. **企业官网 GEO 诊断与修复预览（`geo-doctor`）**：检查不执行 JavaScript 的爬虫实际能读到企业官网的哪些内容，核对主体事实缺失与口径矛盾，生成未发布修复预览包并复测。
3. **小豆个人 Agent 三省六部生活计划（`xiaodou-skill`）**：内置 30 个结构化生活与成长计划（健康运动、学习成长、职业工作、财务生活、习惯关系与皇帝模拟器玩法），支持制定、推进与复盘。
4. **218 期《一人公司纪实》完整公开记录**：从 Day 1 到 No.218 完整记录产品开发、自媒体增长、GEO 实战、收入踩坑与一人公司复盘，可直接作为个人知识库阅读或检索。

---

## 包含的技能

### 1. `douyin-account-diagnosis`（抖音账号商业与流量诊断）
- **适用场景**：已有 20 条以上作品数据（支持 `douyin-open-cli` 导出目录或 CSV/JSON + 逐字稿）的抖音账号复盘、流量下滑排查与变现路径收敛。
- **核心机制**：零外部依赖 Node.js 切片脚本（自动清洗逐字稿噪音、隔离 `n < 3` 孤例）+ 3 大变现模式分流模块（知识付费/IP 线索、内容带货、商单/星图）。
- **相关纪实**：[No.218 抖音推出CLI](docs/2026/day-218.md) · [No.216 如何打造上瘾短视频](docs/2026/day-216.md)
- **目录**：[`skills/douyin-account-diagnosis/`](skills/douyin-account-diagnosis/SKILL.md)

### 2. `geo-doctor`（企业官网 GEO 诊断）
- **适用场景**：帮企业检查自有官网在无 JS 爬虫视角下的可读性、法定主体事实完整性与一致性，输出可验证的修复预览方案（不承诺任何 AI 平台推荐排名）。
- **相关纪实**：[No.191 Geo-doctor](docs/2026/day-191.md) · [No.202 如何给个人博客做GEO](docs/2026/day-202.md) · [No.213 给客户做GEO的实战步骤](docs/2026/day-213.md)
- **目录**：[`skills/geo-doctor/`](skills/geo-doctor/SKILL.md)（独立主仓：[Fangx-AI/geo-doctor](https://github.com/Fangx-AI/geo-doctor)）

### 3. `xiaodou-skill`（小豆三省六部生活计划与皇帝模拟器）
- **适用场景**：结合 30 个结构化生活与执行计划，推进健康、学习、工作、财务与日常习惯复盘。
- **相关纪实**：[No.211 玩下小豆](docs/2026/day-211.md)
- **目录**：[`skills/xiaodou-skill/`](skills/xiaodou-skill/SKILL.md)（独立主仓：[Fangx-AI/awesome-xiaodou](https://github.com/Fangx-AI/awesome-xiaodou)）

### 独立生态工具仓（体积较大或含完整运行环境，按需单独安装）

| 项目 | 一句话说明 | 一键安装 / 访问 |
| --- | --- | --- |
| **[CutDirector](https://github.com/Fangx-AI/cut-director)**（★184） | 面向 ChatCut 的口播视觉导演与动效设计 Skill | `npx -y skills add Fangx-AI/cut-director -g --all` |
| **[翻译翻译 fanyi-fanyi](https://github.com/Fangx-AI/fanyi-fanyi)** | 说人话自动转专业 AI 提示词（3199 条精品提示词 + 本地 BM25） | 见 [Fangx-AI/fanyi-fanyi](https://github.com/Fangx-AI/fanyi-fanyi) |
| **[高性价比人生指南 better-life](https://github.com/Fangx-AI/better-life)**（★50+） | 650 条实用建议，34 个主题，支持全文检索 | 见 [Fangx-AI/better-life](https://github.com/Fangx-AI/better-life) |

---

## 最近更新

- [No.218 抖音推出CLI](docs/2026/day-218.md) · 2026-12-04
- [No.217 每天写作有什么好处](docs/2026/day-217.md) · 2026-12-02
- [No.216 如何打造上瘾短视频](docs/2026/day-216.md) · 2026-12-01
- [No.215 GEO如何归因](docs/2026/day-215.md) · 2026-11-30
- [No.214 给网站接入Google登录](docs/2026/day-214.md) · 2026-11-29

## 全部文章

<details>
<summary>第 201—250 期</summary>

- [No.218 抖音推出CLI](docs/2026/day-218.md)
- [No.217 每天写作有什么好处](docs/2026/day-217.md)
- [No.216 如何打造上瘾短视频](docs/2026/day-216.md)
- [No.215 GEO如何归因](docs/2026/day-215.md)
- [No.214 给网站接入Google登录](docs/2026/day-214.md)
- [No.213 给客户做GEO的实战步骤](docs/2026/day-213.md)
- [No.212 如何免费给网站做增长？](docs/2026/day-212.md)
- [No.211 玩下小豆](docs/2026/day-211.md)
- [No.210 如何养成一个好习惯](docs/2026/day-210.md)
- [No.209 接触更优秀的人](docs/2026/day-209.md)
- [No.208 好风凭借力](docs/2026/day-208.md)
- [No.207 Grok bot 的 Computer use吊打其他平台大模型](docs/2026/day-207.md)
- [No.206 论GEO行业的前景](docs/2026/day-206.md)
- [No.205 独居](docs/2026/day-205.md)
- [No.204 DeepSeek如何通过手机操作](docs/2026/day-204.md)
- [No.203 给博客做 GEO 后，豆包终于开始推荐我的《一人公司纪实》](docs/2026/day-203.md)
- [No.202 如何给个人博客做GEO](docs/2026/day-202.md)
- [No.201 论为什么要做自媒体](docs/2026/day-201.md)

</details>

<details>
<summary>第 151—200 期</summary>

- [No.200 一人公司纪实](docs/2026/day-200.md)
- [No.199 一个小程序爆火的故事](docs/2026/day-199.md)
- [No.198 一分产品是否大于十分流量](docs/2026/day-198.md)
- [No.197 三个 AI Agent 一起开发，终于有了“总指挥”](docs/2026/day-197.md)
- [No.196 2026 GEO 白皮书：AI 搜索优化的格局、商业模式与收费全拆解（20 万字）](docs/2026/day-196.md)
- [No.195 GEO确定是有效果的](docs/2026/day-195.md)
- [No.194 Deepseek再使用](docs/2026/day-194.md)
- [No.193 本周汇总任务](docs/2026/day-193.md)
- [No.192 一人公司纪实突破 400 Star！](docs/2026/day-192.md)
- [No.191 Geo-doctor](docs/2026/day-191.md)
- [No.190 纷纷开且落](docs/2026/day-190.md)
- [No.189 人们对大模型（LLM）能力的认知差距正在急剧拉大](docs/2026/day-189.md)
- [No.188 AI一切化，一切AI化](docs/2026/day-188.md)
- [No.187 孙哥四小时播客长谈拆解](docs/2026/day-187.md)
- [No.186 忙碌、焦虑、专注和目标](docs/2026/day-186.md)
- [No.185 AI时代，没有什么比搞好身体更重要](docs/2026/day-185.md)
- [No.184 难得在小红书拿到一次结果](docs/2026/day-184.md)
- [No.183 纯粹的执行，无视情绪](docs/2026/day-183.md)
- [No.182 我把全网爆火的《高性价比人生指南》做成网站](docs/2026/day-182.md)
- [No.181 一点点优化](docs/2026/day-181.md)
- [No.180 Opus5.5做视频的实力超我想象](docs/2026/day-180.md)
- [No.179 重新尝试Opus5.5](docs/2026/day-179.md)
- [No.178 十项工作的推进](docs/2026/day-178.md)
- [No.177 祝大家节日快乐](docs/2026/day-177.md)
- [No.176 早记录](docs/2026/day-176.md)
- [No.175 我负责任的讲，VibeCoding想赚到钱的本质就是一个字 抄](docs/2026/day-175.md)
- [No.174 如何用Jev在浏览器上做选择题](docs/2026/day-174.md)
- [No.173 一次性讲透 Jev](docs/2026/day-173.md)
- [No.172 文章一键转xhs纪实卡片](docs/2026/day-172.md)
- [No.171 Hypit 一键复制任何博主的视频](docs/2026/day-171.md)
- [No.170 推荐十个Workbuddy顶级Skill](docs/2026/day-170.md)
- [No.169 简洁明了](docs/2026/day-169.md)
- [No.168 近期事项](docs/2026/day-168.md)
- [No.167 GPT Image2.5的十个新玩法](docs/2026/day-167.md)
- [No.166 数学与AI](docs/2026/day-166.md)
- [No.165 习惯的变化](docs/2026/day-165.md)
- [No.164 WorkBuddy 开放平台上线](docs/2026/day-164.md)
- [No.163 MiniMax H3可能是新一轮AI视频革命](docs/2026/day-163.md)
- [No.162 Tab 还是空格](docs/2026/day-162.md)
- [No.161 小白必看的AI热门49词](docs/2026/day-161.md)
- [No.160 解释得像我是五岁小孩](docs/2026/day-160.md)
- [No.159 持续不断的学习和进步](docs/2026/day-159.md)
- [No.158 ELI5，AI隐形水印](docs/2026/day-158.md)
- [No.157 搭建自己的自媒体工作台](docs/2026/day-157.md)
- [No.156 Deepseek Harness 使用体感](docs/2026/day-156.md)
- [No.155 无视中断](docs/2026/day-155.md)
- [No.154 如何对标创作爆款文章](docs/2026/day-154.md)
- [No.153 如何获取高质量AI信息](docs/2026/day-153.md)
- [No.152 自媒体多平台分发很重要](docs/2026/day-152.md)
- [No.151 如何大幅度降低Token消耗量](docs/2026/day-151.md)

</details>

<details>
<summary>第 101—150 期</summary>

- [No.150 如何超过90%的创作者](docs/2026/day-150.md)
- [No.149 保持好状态](docs/2026/day-149.md)
- [No.148 对标爆款视频](docs/2026/day-148.md)
- [No.147 小红书爆款规律，ios实机测试](docs/2026/day-147.md)
- [No.146 ios产品开发，AI剪辑课程](docs/2026/day-146.md)
- [No.145 持续开源Cut-Director](docs/2026/day-145.md)
- [No.143 Codex + ChatCut剪辑心得](docs/2026/day-143.md)
- [No.142 我为什么看好ai剪辑](docs/2026/day-142.md)
- [No.141 三个想法](docs/2026/day-141.md)
- [No.140 筹备新项目（Skill）](docs/2026/day-140.md)
- [No.139 工作环境](docs/2026/day-139.md)
- [No.138 接了一个设计公司的单子](docs/2026/day-138.md)
- [No.137 WorkBuddy多专家模式夯爆了](docs/2026/day-137.md)
- [No.136 科普Codex的环境配置](docs/2026/day-136.md)
- [No.135 AI 时代到底应该学什么？](docs/2026/day-135.md)
- [No.134 浅谈SpaceX](docs/2026/day-134.md)
- [No.133 开源 or 闭源？这是个问题](docs/2026/day-133.md)
- [No.132 从大众心理层面剖析VibeCoding爆火原因](docs/2026/day-132.md)
- [No.131 做产品先要认识自己](docs/2026/day-131.md)
- [No.130 美国 AI 分析师看完中国大厂之后，真正改观的是什么](docs/2026/day-130.md)
- [No.129 你产品的发愿心是什么呢？](docs/2026/day-129.md)
- [No.128 Codex可能在持续读写你的硬盘，导致你的SSD硬盘转速暴跌并损坏](docs/2026/day-128.md)
- [No.127 聊聊看书](docs/2026/day-127.md)
- [No.126 私人生活管家，拍摄视频](docs/2026/day-126.md)
- [No.124 网站更换服务器，速度大幅加快](docs/2026/day-124.md)
- [No.123 回归高强度工作，AI撰写文章](docs/2026/day-123.md)
- [No.122 自由画布上线，小报童更新](docs/2026/day-122.md)
- [No.121 适度打游戏](docs/2026/day-121.md)
- [No.120 两个人如何靠AI把月盈做到十万](docs/2026/day-120.md)
- [No.118 同行用AI赚钱，会带来多大焦虑](docs/2026/day-118.md)
- [No.117 分享两个Codex小技巧](docs/2026/day-117.md)
- [No.116 财富正在向AI集中](docs/2026/day-116.md)
- [No.114 网站史诗级更新，注册用户破万](docs/2026/day-114.md)
- [No.113 把一件小事做好，已经很不容易](docs/2026/day-113.md)
- [No.112 如何用AI阅读财报，小红书自动发布平台搭建](docs/2026/day-112.md)
- [No.111 个人网站恢复，一人公司赚到钱的三类人](docs/2026/day-111.md)
- [No.110 明确目标后的好心情](docs/2026/day-110.md)
- [No.109 不确定感，专注](docs/2026/day-109.md)
- [No.108 复利，高精力的秘密](docs/2026/day-108.md)
- [No.107 多花Token](docs/2026/day-107.md)
- [No.106 有些想法就应该死在脑子里](docs/2026/day-106.md)
- [No.105 对一人公司新的感悟](docs/2026/day-105.md)
- [No.103 微信读书 Skill，AI 中转站 100 问与系统学习](docs/2026/day-103.md)
- [No.102 飞书 CLI，一人公司系统化与 AI 平权](docs/2026/day-102.md)
- [No.101 Codex 手机端，HyperFrames 视频与 AI 剪辑](docs/2026/day-101.md)

</details>

<details>
<summary>第 51—100 期</summary>

- [No.100 一人公司纪实继续更新，Claude 限额与 Codex 思考](docs/2026/day-100.md)
- [No.99 黄仁勋演讲，AI 革命与一人公司的机会](docs/2026/day-99.md)
- [No.98 Karpathy 四步法则，AI 编程与真实记录](docs/2026/day-98.md)
- [No.96 OpenAI 三连炸，语音 AI 和一人公司的销售焦虑](docs/2026/day-96.md)
- [No.94 一人公司大总结](docs/2026/day-94.md)
- [No.93 中转站合作邀请与自动化推广](docs/2026/day-93.md)
- [No.92 五一假期工作汇报](docs/2026/day-92.md)
- [No.90 极简主义、长期注意、我为什么不卖课](docs/2026/day-90.md)
- [No.89 合规性内容与个人网站改造](docs/2026/day-89.md)
- [No.88 孙哥入场中转站，Karpathy 深度访谈](docs/2026/day-88.md)
- [Day 87 网站 5 天破 2000 用户](docs/2026/day-87.md)
- [Day 86 我的信息源、分销系统优化、GitHub 观察](docs/2026/day-86.md)
- [Day 85 AI 对传统行业的冲击](docs/2026/day-85.md)
- [Day 84 强烈的使命感](docs/2026/day-84.md)
- [Day 83 个人 AI 生图网站正式上线](docs/2026/day-83.md)
- [Day 82 专注于问题](docs/2026/day-82.md)
- [Day 81 信息差与执行力](docs/2026/day-81.md)
- [Day 75 忽略情绪，持续做事](docs/2026/day-75.md)
- [Day 73 但行好事，莫问前程](docs/2026/day-73.md)
- [Day 72 拍视频、写文章、个人网站上线](docs/2026/day-72.md)
- [周报 No.10 竭尽所能去提升自己的价值感](docs/2026/week-10.md)
- [周报 No.9 极端的厌恶带来极端的成长](docs/2026/week-9.md)
- [周报 No.8 改用周报形式更新](docs/2026/week-8.md)

</details>

<details>
<summary>第 1—50 期</summary>

- [Day 48 五条口播全平台上线](docs/2026/day-48.md)
- [Day 47 五条口播全网发布](docs/2026/day-47.md)
- [Day 46 个人网站迁移阿里云](docs/2026/day-46.md)
- [Day 45 飞书 AI 蜂群协同优化，个人网站上线](docs/2026/day-45.md)
- [Day 44 专注做事导致共情能力下降](docs/2026/day-44.md)
- [Day 43 飞书搭建 AI 蜂群](docs/2026/day-43.md)
- [Day 42 给用户带来价值感](docs/2026/day-42.md)
- [Day 41 公众号内容做减法](docs/2026/day-41.md)
- [Day 40 但行好事，莫问前程](docs/2026/day-40.md)
- [Day 39 一篇吃透 OpenClaw Skills](docs/2026/day-39.md)
- [Day 38 每天花三小时产出一篇深度文章](docs/2026/day-38.md)
- [Day 37 战略调整，垂直 OpenClaw 方向](docs/2026/day-37.md)
- [Day 36 小红书文章转图文，批量科普视频](docs/2026/day-36.md)
- [Day 35 调研批量带货视频](docs/2026/day-35.md)
- [Day 34 御己 App，AI 与正则识别的平衡](docs/2026/day-34.md)
- [Day 33 拍了五条短视频](docs/2026/day-33.md)
- [Day 32 技术工具选择，口播视频矩阵启动](docs/2026/day-32.md)
- [Day 31 隐私合规 6 件事](docs/2026/day-31.md)
- [Day 30 一人公司一个月小结](docs/2026/day-30.md)
- [Day 29 孤独是创业者的常态](docs/2026/day-29.md)
- [Day 27 Apple Developer 注册](docs/2026/day-27.md)
- [Day 26 累的像条狗](docs/2026/day-26.md)
- [Day 25 我的软件封禁记录](docs/2026/day-25.md)
- [Day 23 过年停更一天](docs/2026/day-23.md)
- [Day 22 深度研究 OpenClaw](docs/2026/day-22.md)
- [Day 21 OpenClaw 教程迭代](docs/2026/day-21.md)
- [Day 20 过年停更一天](docs/2026/day-20.md)
- [Day 19 关于服务器的选择问题](docs/2026/day-19.md)
- [Day 17 但行好事，莫问前程，保持良好心态](docs/2026/day-17.md)
- [Day 16 关于方向的思考](docs/2026/day-16.md)
- [Day 15 稳定工作](docs/2026/day-15.md)
- [Day 14 Chrome 插件提交审核，网站开发完成](docs/2026/day-14.md)
- [Day 13 深耕内容和工具收尾](docs/2026/day-13.md)
- [Day 12 从 AI 碎片化内耗到内容生产结构化闭环](docs/2026/day-12.md)
- [Day 11 解决 AI 对话繁琐问题](docs/2026/day-11.md)
- [Day 10 产品合规是一切的前提](docs/2026/day-10.md)
- [Day 9 国内独立开发者为什么这么难](docs/2026/day-9.md)
- [Day 8 加强学习](docs/2026/day-8.md)
- [Day 7 减负](docs/2026/day-7.md)
- [Day 6 主业间隙用 AI 造工具](docs/2026/day-6.md)
- [Day 5 DeskFlow 移动端开发攻坚](docs/2026/day-5.md)
- [Day 3 DeskFlow 优化收尾](docs/2026/day-3.md)
- [Day 2 DeskFlow v1.0.3 发布](docs/2026/day-2.md)
- [Day 1 桌面代办清单 DeskFlow](docs/2026/day-1.md)

</details>

---

## 合规与隐私边界

- 本仓库内置切片与诊断脚本仅做本地只读分析，不上传用户私有数据、账号凭据或逐字稿。
- 请勿将个人 API Key、Cookie、私有客户数据或未脱敏账号记录提交至公开仓库。
- 所有商业与内容诊断结论均基于已提供样本数据，不构成收益承诺。

> 先做一个真实能跑起来的版本，再一点点把它变好。

[贡献与纠错](CONTRIBUTING.md) · [内容更新说明](docs/github-reading-layout.md)
