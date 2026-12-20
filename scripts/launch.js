'use strict';

/**
 * Bootstrap dependency.
 *
 * Di Termux/Android, library native (davey untuk voice E2EE) tidak bisa
 * di-dlopen dari /sdcard (FUSE mount tanpa eksekusi). Karena itu dependency
 * dipasang di $HOME/discord-bot-deps dan diarahkan lewat NODE_PATH.
 * Di mesin lain, bootstrap ini jatuh ke node_modules biasa dan tidak berefek.
 *
 * Pemakaian: node scripts/launch.js <path-ke-script>
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

const candidates = [
  process.env.DISCORD_BOT_MODULES,
  path.join(os.homedir(), 'discord-bot-deps', 'node_modules'),
].filter(Boolean);

for (const dir of candidates) {
  if (fs.existsSync(dir)) {
    process.env.NODE_PATH = [dir, process.env.NODE_PATH].filter(Boolean).join(path.delimiter);
    Module._initPaths();
    break;
  }
}

// Peringatan dini: voice native module harus bisa dimuat
try {
  require('@discordjs/voice');
} catch (err) {
  console.warn(`[launch] @discordjs/voice failed to load (${String(err.message).split('\n')[0]})`);
  console.warn('[launch] Voice features will fail. On Termux run: npm run deps');
}

const target = process.argv[2];
if (!target) {
  console.error('usage: node scripts/launch.js <script>');
  process.exit(1);
}

const mod = require(path.resolve(target));

// Bila target mengekspor start() (src/index.js), jalankan bot-nya.
if (mod && typeof mod.start === 'function') mod.start();
