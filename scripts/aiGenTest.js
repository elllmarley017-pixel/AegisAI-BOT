'use strict';
// Uji live generator nama (AI asli, tanpa Discord).
require('dotenv').config();
const { AIService } = require('../src/services/aiService');
const gen = require('../src/services/aiNameGenerator');

const ai = new AIService({
  apiKey: process.env.AI_API_KEY,
  baseUrl: process.env.AI_BASE_URL,
  model: process.env.AI_MODEL,
});

(async () => {
  try {
    const roles = await gen.generateRoleNames(ai, {
      roles: [
        { id: 'r1', name: 'Member' },
        { id: 'r2', name: 'Moderator' },
        { id: 'r3', name: 'VIP' },
      ],
      theme: 'elegant',
      emoji: true,
    });
    console.log('ROLE NAMES:', JSON.stringify([...roles]));

    const rolesNoEmoji = await gen.generateRoleNames(ai, {
      roles: [{ id: 'r1', name: 'Member' }, { id: 'r2', name: 'VIP' }],
      theme: 'coding',
      emoji: false,
    });
    console.log('ROLE NAMES (no emoji):', JSON.stringify([...rolesNoEmoji]));

    const chans = await gen.generateNewChannels(ai, {
      existing: [
        { name: 'general', type: 'text', category: 'Umum' },
        { name: 'rules', type: 'text', category: 'Info' },
        { name: 'Voice Lobby', type: 'voice', category: 'Voice' },
      ],
      theme: 'gamer',
      emoji: true,
      stats: { members: 32, roles: 8 },
    });
    console.log('NEW CHANNELS:', JSON.stringify(chans, null, 0));

    const renames = await gen.generateChannelRenames(ai, {
      channels: [
        { id: 'c1', name: 'general', type: 'text' },
        { id: 'c2', name: 'announcements', type: 'announcement' },
      ],
      theme: 'coding',
      emoji: false,
    });
    console.log('RENAMES:', JSON.stringify([...renames]));
  } catch (err) {
    console.log('LIVE FAILED:', err.code || '', err.message, err.preview || '');
    process.exitCode = 1;
  }
})();
