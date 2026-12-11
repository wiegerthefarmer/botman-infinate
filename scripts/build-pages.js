'use strict';

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const output = path.resolve(process.argv[2] || '_site');
const revision = process.env.GITHUB_SHA;
if (!/^[a-f0-9]{40}$/.test(revision || '')) throw new Error('A full GITHUB_SHA is required');

const version = revision.slice(0, 12);
const versioned = path.join(output, 'assets', version);
fs.mkdirSync(versioned, { recursive: true });
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const published = html.replace(/\b(src|href)="(src\/[\w.-]+\.js|style\.css)"/g, (_, attribute, file) =>
  `${attribute}="assets/${version}/${file}"`);
fs.writeFileSync(path.join(output, 'index.html'), published);
fs.cpSync(path.join(root, 'src'), path.join(versioned, 'src'), { recursive: true });
fs.copyFileSync(path.join(root, 'style.css'), path.join(versioned, 'style.css'));
// The demo displays EST, a fixed offset of five hours behind UTC.
const date = new Date(Date.now() - 5 * 60 * 60 * 1000).toISOString().slice(0, 16).replace('T', ' ');
const stamp = `window.BOTMAN_BUILD = '${date} EST ${revision.slice(0, 7)}';\n`;
fs.writeFileSync(path.join(versioned, 'src', 'build.js'), stamp);
// Old copies of index.html and direct links can still resolve their original paths.
fs.cpSync(path.join(versioned, 'src'), path.join(output, 'src'), { recursive: true });
fs.copyFileSync(path.join(versioned, 'style.css'), path.join(output, 'style.css'));
