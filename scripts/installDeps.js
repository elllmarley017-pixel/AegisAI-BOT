'use strict';

/**
 * Pasang dependency ke lokasi yang bisa memuat modul native.
 * Di Termux/Android: $HOME/discord-bot-deps (karena /sdcard tidak bisa dlopen).
 * Jalankan: npm run deps
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const dest = process.env.DISCORD_BOT_DEPS || path.join(os.homedir(), 'discord-bot-deps');
const root = path.join(__dirname, '..');

fs.mkdirSync(dest, { recursive: true });
fs.copyFileSync(path.join(root, 'package.json'), path.join(dest, 'package.json'));
const lock = path.join(root, 'package-lock.json');
if (fs.existsSync(lock)) fs.copyFileSync(lock, path.join(dest, 'package-lock.json'));

console.log(`installing dependencies in ${dest} …`);
execFileSync('npm', ['install', '--no-audit', '--no-fund'], { cwd: dest, stdio: 'inherit' });
console.log(`done. node_modules: ${path.join(dest, 'node_modules')}`);
