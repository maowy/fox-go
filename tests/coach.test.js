#!/usr/bin/env node
'use strict';

const path = require('path');
const root = path.resolve(__dirname, '..');
require(path.join(root, 'js/ai.js'));
const Coach = require(path.join(root, 'js/coach.js'));

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ok  ' + name); }
  else { fail++; console.log('  FAIL ' + name + (extra ? ' — ' + extra : '')); }
}

const now = new Date();
const iso = now.toISOString();

function game(winner, completed, extra) {
  return Object.assign({
    id: 'g' + Math.random(),
    date: iso,
    stage: 1,
    size: 5,
    aiName: '小猫咪',
    moves: [],
    metrics: { kidCaptures: 0, atariEscapes: 0, atariEvents: 0, hints: 0, undos: 0, maxCapture: 0 },
    duration: 60,
    stars: 1,
    result: { winner, black: 5, white: 5, diff: 0, completed, reason: completed ? 'pass' : 'leave' },
    abandoned: !completed,
  }, extra || {});
}

const state = {
  childName: '测试娃',
  stage: 1,
  games: [
    game('draw', true),
    game('kid', true),
    game('ai', true),
    game(null, false),
  ],
  drillDays: {},
  badges: {},
};

const r = Coach.weeklyReport(state, 0);
ok('完成局数只算下完的', r.stats.completed === 3, 'got ' + r.stats.completed);
ok('赢棋数正确', r.stats.wins === 1, 'got ' + r.stats.wins);
ok('输棋数正确', r.stats.losses === 1, 'got ' + r.stats.losses);
ok('平局不被算成输', r.stats.draws === 1, 'got ' + r.stats.draws);
ok('中途离开记为练习', r.stats.practice === 1, 'got ' + r.stats.practice);
ok('有数据时 hasData 为真', r.hasData === true);
ok('报告文本包含「平」', /平/.test(r.text), r.text.slice(0, 80));

const empty = Coach.weeklyReport({ childName: '朵朵', stage: 1, games: [], drillDays: {}, badges: {} }, 0);
ok('无数据也能生成报告', empty.hasData === false && /还没有下棋/.test(empty.text));

console.log(`\n${pass} tests passed${fail ? `, ${fail} failed` : ''}`);
process.exit(fail ? 1 : 0);
