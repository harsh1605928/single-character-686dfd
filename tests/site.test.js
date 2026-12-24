import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const root = new URL('../public/', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const html = read('index.html');
const css = read('styles.css');
const js = readdirSync(new URL('js/', root)).map((f) => read(`js/${f}`)).join('\n');
const all = (re, s) => [...s.matchAll(re)].map((m) => m[1]);

test('every in-page link and referenced file exists', () => {
  const ids = all(/\bid="([^"]+)"/g, html);
  assert.equal(new Set(ids).size, ids.length, 'ids must be unique');
  for (const id of all(/(?:href="#|aria-labelledby="|aria-describedby="|for=")([^"]+)"/g, html)) assert.ok(ids.includes(id), `#${id}`);
  for (const file of [...all(/(?:src|href)="(\/[^"]+)"/g, html), ...all(/url\("(\/[^"]+)"\)/g, css)]) {
    assert.ok(existsSync(new URL(`.${file}`, root)), file);
  }
  for (const id of all(/\$\('([\w-]+)'\)/g, js)) assert.ok(ids.includes(id), `script uses #${id}`);
});

test('pasted data has no route off the page', () => {
  assert.doesNotMatch(js, /\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|localStorage|sessionStorage|indexedDB|document\.cookie/);
  assert.doesNotMatch(html, /\saction=|(?:src|href)="(?:https?:)?\/\//);
  assert.doesNotMatch(html.match(/<textarea[^>]*>/)[0], /\sname=/);
});

test('the page says the company is fictional', () => {
  assert.match(html.match(/<title>(.*)<\/title>/)[1], /fictional/);
  assert.match(html, /Fictional company, illustrative data/);
  assert.match(html, /<noscript>[\s\S]*illustrative[\s\S]*not reported[\s\S]*<\/noscript>/);
});
