#!/usr/bin/env node
/* 小狐狸围棋 · 周报生成器
 *
 * 用法：
 *   node tools/weekly_report.js                 # 本周，写到 reports/
 *   node tools/weekly_report.js --offset -1     # 上周
 *   node tools/weekly_report.js --stdout        # 直接打印 Markdown
 *   node tools/weekly_report.js --html          # 额外生成可打印的 HTML
 *
 * 数据来自 data/state.json（server.py 保存的那份）。没有数据也能生成一份友好周报。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
require(path.join(ROOT, 'js/ai.js'));
const Coach = require(path.join(ROOT, 'js/coach.js'));

function parseArgs(argv) {
  const out = { offset: 0, html: false, stdout: false, json: false, state: path.join(ROOT, 'data/state.json') };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--offset') out.offset = parseInt(argv[++i], 10) || 0;
    else if (a === '--state') out.state = path.resolve(argv[++i]);
    else if (a === '--out') out.out = path.resolve(argv[++i]);
    else if (a === '--html') out.html = true;
    else if (a === '--stdout') out.stdout = true;
    else if (a === '--json') out.json = true;
    else if (a === '--help' || a === '-h') out.help = true;
    else throw new Error(`不认识的参数：${a}`);
  }
  return out;
}

function loadState(file) {
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (raw && raw.state && typeof raw.state === 'object') return raw.state;
    if (raw && typeof raw === 'object') return raw;
  } catch (e) {
    if (e.code !== 'ENOENT') console.warn(`[周报] 读取 ${file} 失败：${e.message}`);
  }
  return { childName: '小朋友', stage: 1, games: [], drillDays: {}, badges: {} };
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function weekLabel(offset) {
  if (offset === 0) return '本周';
  if (offset === -1) return '上周';
  return `${-offset} 周前`;
}

function dateStamp(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function markdown(r) {
  const s = r.stats;
  const lines = [];
  lines.push(`# 小狐狸围棋 · ${weekLabel(r.offset)}学习报告`);
  lines.push('');
  lines.push(`**${r.childName}** ｜ ${r.range} ｜ 第 ${r.stage.id} 关 · ${r.stage.name}`);
  lines.push('');
  lines.push('## 这周发生了什么');
  lines.push('');
  if (r.hasData) {
    lines.push(`- 下棋 **${s.games} 盘**，完成 **${s.completed} 盘**；赢 **${s.wins} 盘**${s.losses ? `，输 ${s.losses} 盘` : ''}${s.draws ? `，平 ${s.draws} 盘` : ''}`);
    if (s.practice) lines.push(`- 另外有 **${s.practice} 盘**没下完，记成了练习，不算输`);
    lines.push(`- 一共 **${s.minutes} 分钟**，平均每盘 ${s.completed ? Math.round(s.minutes / s.completed) : 0} 分钟`);
    lines.push(`- 吃掉 **${s.captures} 颗**白棋，最多一盘吃 ${s.maxCapture} 颗`);
    lines.push(`- 成功逃跑 **${s.escapes} 次**，遇到叫吃 **${s.atariEvents} 次**`);
    lines.push(`- 完成小挑战 **${r.drills} 道**，答对 **${r.drillCorrect} 道**`);
    lines.push(`- 用提示 ${s.hints} 次、悔棋 ${s.undos} 次，得到 ${s.stars} 颗星`);
  } else {
    lines.push(`${r.childName}这周还没有下棋。先从每天 10 分钟、一周 3 次开始，比一次下很久更容易坚持。`);
  }
  lines.push('');
  lines.push('## 每天下棋');
  lines.push('');
  lines.push('| 星期 | 一 | 二 | 三 | 四 | 五 | 六 | 日 |');
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- |');
  lines.push(`| 盘数 | ${r.daily.map((d) => d.games).join(' | ')} |`);
  lines.push(`| 分钟 | ${r.daily.map((d) => d.minutes).join(' | ')} |`);
  lines.push('');
  lines.push('## 四项本领');
  lines.push('');
  lines.push('| 本领 | 现在 | 这周变化 |');
  lines.push('| --- | --- | --- |');
  for (const sk of Coach.SKILLS) {
    const v = Math.round((r.skills[sk.key] && r.skills[sk.key].value) || 0);
    const d = r.delta[sk.key] || 0;
    lines.push(`| ${sk.label} | ${v} / 100 | ${d > 0 ? '+' + d : d === 0 ? '持平' : d} |`);
  }
  lines.push('');
  if (r.highlight) {
    lines.push('## 本周高光');
    lines.push('');
    lines.push(r.highlight.text + (r.highlightGame ? `（${new Date(r.highlightGame.date).getMonth() + 1}月${new Date(r.highlightGame.date).getDate()}日）` : ''));
    lines.push('');
  }
  lines.push('## 下周这样练');
  lines.push('');
  r.plan.forEach((p, i) => lines.push(`${i + 1}. ${p}`));
  lines.push('');
  lines.push('## 给家长的话');
  lines.push('');
  r.tips.forEach((p) => lines.push(`- ${p}`));
  lines.push('');
  lines.push('---');
  lines.push('');
  lines.push('小狐狸围棋 · 记录在家庭棋室里，孩子的数据只保存在自己的电脑上。');
  return lines.join('\n');
}

function html(r) {
  const s = r.stats;
  const skillRows = Coach.SKILLS.map((sk) => {
    const v = Math.round((r.skills[sk.key] && r.skills[sk.key].value) || 0);
    const d = r.delta[sk.key] || 0;
    return `<div class="skill"><span>${esc(sk.short)}</span><div class="bar"><i style="width:${v}%;background:${sk.color}"></i></div><b>${v}${d ? (d > 0 ? ` <em class="up">+${d}</em>` : ` <em class="down">${d}</em>`) : ''}</b></div>`;
  }).join('');
  const maxG = Math.max(1, ...r.daily.map((d) => d.games));
  const bars = r.daily.map((d) => `<div class="day"><div class="bar-wrap"><i style="height:${d.games ? 8 + Math.round(d.games / maxG * 58) : 3}px" class="${d.games ? 'has' : ''}"></i></div><small>${d.label}</small></div>`).join('');
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>小狐狸围棋 · ${esc(weekLabel(r.offset))}学习报告</title>
<style>
  :root{--ink:#2c2a26;--muted:#786a57;--line:#e8d6bc;--green:#2e7d5b;--soft:#ddf0e4;--bg:#fdf6e8;--yellow:#f6c34c}
  *{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font-family:"Yuanti SC","Hiragino Sans GB","PingFang SC","Microsoft YaHei",sans-serif;line-height:1.65}
  .page{max-width:720px;margin:28px auto;background:#fffdf8;border:1.5px solid var(--line);border-radius:26px;padding:30px 32px;box-shadow:0 12px 30px rgba(90,62,25,.08)}
  h1{font-size:25px;margin:0 0 6px}h2{font-size:17px;margin:26px 0 10px;color:var(--green)}h3{font-size:14px;margin:18px 0 8px}
  .meta{color:var(--muted);font-size:13px}.hero{background:linear-gradient(150deg,#e9f7ee,#d8efe1);border:1px solid #a9d6ba;border-radius:18px;padding:16px 18px;margin:18px 0}
  .hero p{margin:0;font-size:14px}.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:16px 0}
  .stat{background:#fff8ec;border:1px solid var(--line);border-radius:14px;padding:10px;text-align:center}
  .stat b{display:block;font-size:22px;color:var(--green)}.stat span{font-size:11px;color:var(--muted)}
  .days{display:flex;gap:10px;align-items:flex-end;height:92px;padding:6px 0}.day{flex:1;text-align:center;display:flex;flex-direction:column;justify-content:flex-end;height:100%;gap:5px}
  .bar-wrap{flex:1;display:flex;align-items:flex-end;justify-content:center}.bar-wrap i{display:block;width:20px;border-radius:6px 6px 2px 2px;background:#eee1cb}.bar-wrap i.has{background:linear-gradient(180deg,#70c396,var(--green))}
  .day small{font-size:10px;color:var(--muted)}
  .skill{display:grid;grid-template-columns:78px 1fr 58px;gap:10px;align-items:center;margin:8px 0;font-size:12px}.skill .bar{height:7px;background:#f3e8d6;border-radius:99px;overflow:hidden}.skill .bar i{display:block;height:100%;border-radius:99px}.skill b{text-align:right;font-size:11px;color:var(--muted)}em{font-style:normal}.up{color:var(--green)}.down{color:#9a4014}
  .plan{padding-left:20px}.plan li{margin:6px 0;font-size:13px}.tip{background:#fff0c7;border-radius:12px;padding:10px 14px;font-size:12.5px;color:#6b4c0c}
  .tip p{margin:4px 0}.foot{text-align:center;color:var(--muted);font-size:10.5px;margin-top:24px;border-top:1px dashed var(--line);padding-top:12px}
  @media print{body{background:#fff}.page{border:0;box-shadow:none;margin:0;padding:0;max-width:none}h2{break-after:avoid}.hero,.stat,.tip{break-inside:avoid}}
  @media(max-width:560px){.page{margin:0;border-radius:0;padding:20px 16px}.stats{grid-template-columns:repeat(2,1fr)}}
</style></head><body><div class="page">
<h1>小狐狸围棋 · ${esc(weekLabel(r.offset))}学习报告</h1>
<div class="meta">${esc(r.childName)} ｜ ${esc(r.range)} ｜ 第 ${r.stage.id} 关 · ${esc(r.stage.name)}</div>
<div class="hero"><p><b>${r.hasData ? `${esc(r.childName)}这周下了 ${s.games} 盘棋` : `${esc(r.childName)}这周还没有下棋`}</b><br>${r.hasData ? `一共 ${s.minutes} 分钟，赢了 ${s.wins} 盘${s.losses ? `，输了 ${s.losses} 盘` : ''}${s.draws ? `，平了 ${s.draws} 盘` : ''}${s.practice ? `，还有 ${s.practice} 盘练习` : ''}。吃掉 ${s.captures} 颗白棋，完成 ${r.drills} 道小挑战。` : '先从每天 10 分钟开始吧。下完一盘，记得点「看复盘」，再让她自己说说最喜欢哪一手。'}</p></div>
<div class="stats">
  <div class="stat"><b>${s.completed}</b><span>完成（盘）</span></div>
  <div class="stat"><b>${s.wins}</b><span>赢棋（盘）</span></div>
  <div class="stat"><b>${s.captures}</b><span>吃掉白棋（颗）</span></div>
  <div class="stat"><b>${r.drills}</b><span>小挑战（道）</span></div>
</div>
<h2>每天下棋</h2><div class="days">${bars}</div>
<h2>四项本领</h2>${skillRows}
${r.highlight ? `<h2>本周高光</h2><p>${esc(r.highlight.text)}${r.highlightGame ? `（${new Date(r.highlightGame.date).getMonth() + 1}月${new Date(r.highlightGame.date).getDate()}日）` : ''}</p>` : ''}
<h2>下周这样练</h2><ol class="plan">${r.plan.map((p) => `<li>${esc(p)}</li>`).join('')}</ol>
<h2>给家长的话</h2><div class="tip">${r.tips.map((p) => `<p>${esc(p)}</p>`).join('')}</div>
<div class="foot">小狐狸围棋 · 记录在家庭棋室里，孩子的数据只保存在自己的电脑上。</div>
</div></body></html>`;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('用法: node tools/weekly_report.js [--offset 0] [--state data/state.json] [--out 文件] [--html] [--stdout] [--json]');
    return;
  }
  const state = loadState(args.state);
  const r = Coach.weeklyReport(state, args.offset);
  if (args.json) {
    console.log(JSON.stringify(r, null, 2));
    return;
  }
  const md = markdown(r);
  if (args.stdout) {
    console.log(md);
  } else {
    const reportsDir = path.join(ROOT, 'reports');
    fs.mkdirSync(reportsDir, { recursive: true });
    const base = path.join(reportsDir, `围棋周报-${dateStamp(r.start)}`);
    const out = args.out || `${base}.md`;
    fs.writeFileSync(out, md + '\n', 'utf8');
    console.log(`[周报] 已写入 ${out}`);
    if (args.html) {
      fs.writeFileSync(`${base}.html`, html(r), 'utf8');
      console.log(`[周报] 已写入 ${base}.html`);
    }
  }
}

try {
  main();
} catch (e) {
  console.error(`[周报] ${e.message}`);
  process.exit(1);
}
