# fangxin-skills

[中文](./README.md) | English

Ready-to-install Agent Skills for running a solo business, alongside public entries from **One-Person Company Journal**.

**[Join FangXin’s WeChat Q&A group (CNY 199 per person)](#fangxin-wechat-qa-group)**

## Quick Install

```bash
# Install all bundled skills
npx -y skills add Fangx-AI/fangxin-skills -g --all

# Or install by skill name
npx -y skills add Fangx-AI/fangxin-skills --skill douyin-account-diagnosis -g
npx -y skills add Fangx-AI/fangxin-skills --skill douyin-get -g
npx -y skills add Fangx-AI/fangxin-skills --skill geo-doctor -g
npx -y skills add Fangx-AI/fangxin-skills --skill geo-article-writer -g
```

## 1. Media & Content Growth

- [**`douyin-account-diagnosis`**](skills/douyin-account-diagnosis/SKILL.md) — One-click Douyin account diagnosis.
- [**`douyin-get`**](skills/douyin-get/SKILL.md) — One-click offline Douyin data & transcript extractor.
- [**`fx-promo`**](https://github.com/Fangx-AI/fx-promo) helps you make editable promotional videos with Codex. [Watch popular Astra promos](https://fangx-ai.github.io/fx-promo/) and adapt the prompts with 12 industry guides. (`npx -y skills add Fangx-AI/fx-promo --skill fx-promo -a codex -g`)
- **[Fangxin Cut Skill](https://github.com/Fangx-AI/fangxin-cut-skill)** — Add whiteboard animations, behind-subject typography and captions to talking-head videos. Installs as `whiteboard-viz`. (`npx -y skills add Fangx-AI/fangxin-cut-skill --skill whiteboard-viz`)
- **[water-koubo](https://github.com/waterbrojx/water-koubo)** `by @waterbrojx` — One-click viral Douyin talking-head script remixing. (`npx -y skills add waterbrojx/water-koubo -g --all`)
- **[weiyu-vibevideo-skills](https://github.com/sakuraoxo-clio/weiyu-vibevideo-skills)** `by @sakuraoxo` — AI vertical video editing with behind-subject typography & PiP relationship boards. (`npx -y skills add sakuraoxo-clio/weiyu-vibevideo-skills -g --all`)
- **[baoyu-post-to-x](https://github.com/JimLiu/baoyu-skills/tree/main/skills/baoyu-post-to-x)** `by @JimLiu` — One-click X posts & illustrated X Articles publishing. (`npx -y skills add JimLiu/baoyu-skills --skill baoyu-post-to-x -g`)
- **[Moya Cover](https://github.com/Fangx-AI/video-cover-studio)** — One-click Xiaohongshu viral cover generator.

## 2. GEO & AI Search Acquisition

- [**`geo-doctor`**](skills/geo-doctor/SKILL.md) — One-click enterprise website GEO audit.
- [**`geo-article-writer`**](skills/geo-article-writer/SKILL.md) — One-click high-citation GEO article writer.
- **[GEO Learning Map](https://github.com/Fangx-AI/geo-learning-map-news)** — Global AI search & GEO tracker.

## 3. Solo-Founder Resources

- **[better-life](https://github.com/Fangx-AI/better-life)** (★50+) — 650 practical life & money-saving guides.

## 4. One-Person Company Journal

The [Chinese archive](./README.md#全部文章) contains <!-- journal-count -->190 entries, latest issue No. 229<!-- /journal-count -->. The [articles](docs/2026/) keep their original issue numbers, including gaps.

<a id="community--licensing"></a>

## FangXin WeChat Q&A Group

**FangXin实战答疑群01 · CNY 199 per person**. We share AI news daily. A friend and I answer questions about creating content and using AI tools, from choosing a Skill for slide decks to making an AI-edited script sound natural.

**To apply**, scan the code below in WeChat or search for `Morigest` to add me (FangXin) as a contact. Include “申请加入答疑群” in your friend request.

<p>
  <img src="assets/fangxin-wechat.jpg" alt="Scan to add FangXin on WeChat and apply to join the Q&A group" width="300" />
</p>

## Author and Licensing

- **Author**: FangXin (方鑫) · [fxin.cc](https://fxin.cc) · [Image2.fun](https://image2.fun) · [953995271@qq.com](mailto:953995271@qq.com)
- **Personal & non-commercial workflows**: Free to use.
- **Commercial use**: Contact the author for written commercial authorization, or unlock commercial usage via the paid One-Person Company community. Sub-skills with explicit open-source licenses (e.g., `skills/geo-doctor/LICENSE`) remain governed by their original license.
