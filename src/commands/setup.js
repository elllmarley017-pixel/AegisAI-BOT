'use strict';

/**
 * /setup — rekomendasi struktur server dari AI.
 * option:new  → buat channel baru yang belum ada (nama, kategori, topik dari AI)
 * option:all  → hanya ubah nama channel yang sudah ada (kategori/role/setting tetap)
 */

const { SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags } = require('discord.js');
const { okEmbed, errorEmbed, infoEmbed, addField } = require('../utils/embeds');
const { withDiscordRetry, sleep } = require('../utils/retry');
const {
  generateNewChannels, generateChannelRenames, normalizeKey, uniqueName, ROLE_NAME_LIMIT,
} = require('../services/aiNameGenerator');

const MAX_NEW_CHANNELS = 10;
const MAX_RENAME_CHANNELS = 40;
const PACING_MS = 250;

const TYPE_MAP = {
  text: ChannelType.GuildText,
  voice: ChannelType.GuildVoice,
  category: ChannelType.GuildCategory,
  forum: ChannelType.GuildForum,
  announcement: ChannelType.GuildAnnouncement,
};

const TYPE_LABEL = new Map([
  [ChannelType.GuildText, 'text'],
  [ChannelType.GuildVoice, 'voice'],
  [ChannelType.GuildCategory, 'category'],
  [ChannelType.GuildForum, 'forum'],
  [ChannelType.GuildAnnouncement, 'announcement'],
  [ChannelType.GuildStageVoice, 'voice'],
]);

function canUse(perms) {
  return Boolean(
    perms?.has?.(PermissionFlagsBits.Administrator)
    || perms?.has?.(PermissionFlagsBits.ManageChannels)
    || perms?.has?.(PermissionFlagsBits.ManageGuild)
  );
}

function typeLabel(channel) {
  return TYPE_LABEL.get(channel.type) || 'text';
}

function requestedBit(type) {
  switch (type) {
    case 'voice': return PermissionFlagsBits.Connect;
    case 'category': return PermissionFlagsBits.ManageChannels;
    case 'forum': return PermissionFlagsBits.ManageChannels;
    default: return PermissionFlagsBits.SendMessages;
  }
}

function progressEmbed(theme, emoji, done, total, current) {
  return infoEmbed('🧩 Setup — running', `**${done}/${total}** channel`)
    .addFields(
      { name: 'Theme', value: `\`${theme}\``, inline: true },
      { name: 'Emoji', value: `\`${emoji ? 'on' : 'off'}\``, inline: true },
      { name: 'Terakhir', value: current ? `\`${current.slice(0, 80)}\`` : '—', inline: true },
    );
}

/** Duplikat nama: sama persis, atau salah satu memuat yang lain (fungsi sama). */
function isDuplicate(key, existingKeys) {
  if (!key) return true;
  for (const existing of existingKeys) {
    if (!existing) continue;
    if (existing === key) return true;
    if (key.length >= 4 && existing.length >= 4 && (existing.includes(key) || key.includes(existing))) return true;
  }
  return false;
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('setup')
    .setDescription('Rebuild server structure with AI')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .setDMPermission(false)
    .addStringOption((opt) => opt
      .setName('option')
      .setDescription('new = add missing channels, all = rename existing channels')
      .setRequired(true)
      .addChoices({ name: 'new', value: 'new' }, { name: 'all', value: 'all' }))
    .addStringOption((opt) => opt
      .setName('type')
      .setDescription('Server theme')
      .setRequired(true)
      .addChoices(
        { name: 'elegant', value: 'elegant' },
        { name: 'gamer', value: 'gamer' },
        { name: 'coding', value: 'coding' },
      ))
    .addStringOption((opt) => opt
      .setName('emoji')
      .setDescription('Add emoji to channel names')
      .setRequired(true)
      .addChoices({ name: 'on', value: 'on' }, { name: 'off', value: 'off' })),

  async execute(interaction, ctx) {
    const { logger, aiService } = ctx;
    const ephemeral = MessageFlags.Ephemeral;
    const guild = interaction.guild;

    /* 1. izin pengguna */
    if (!canUse(interaction.memberPermissions)) {
      return interaction.reply({
        embeds: [errorEmbed('❌ Access denied', 'Requires **Manage Channels**, **Manage Server**, or **Administrator**.')],
        flags: ephemeral,
      });
    }

    const me = guild?.members?.me;
    if (!me?.permissions?.has?.(PermissionFlagsBits.ManageChannels)) {
      return interaction.reply({
        embeds: [errorEmbed('❌ Missing permission', 'Grant the bot **Manage Channels** and retry.')],
        flags: ephemeral,
      });
    }

    const option = interaction.options.getString('option', true);
    const theme = interaction.options.getString('type', true);
    const emoji = interaction.options.getString('emoji', true) === 'on';

    await interaction.deferReply({ flags: ephemeral });
    await interaction.editReply({ embeds: [progressEmbed(theme, emoji, 0, 0, 'menganalisis server…')] });

    try {
      if (option === 'new') return await runNew(interaction, ctx, { guild, theme, emoji });
      return await runRenameAll(interaction, ctx, { guild, theme, emoji });
    } catch (err) {
      logger.error(`[setup] ${option} failed: ${err?.stack || err}`);
      return interaction.editReply({
        embeds: [errorEmbed('❌ Setup failed', err?.code === 'AI_INVALID_JSON'
          ? 'AI returned invalid JSON. Try again.'
          : 'Terjadi kesalahan saat memproses struktur server.')],
      });
    }
  },
};

/* ─────────────────────── option:new ─────────────────────── */

async function runNew(interaction, ctx, { guild, theme, emoji }) {
  const { logger, aiService } = ctx;
  const channels = [...guild.channels.cache.values()];

  const existing = channels.map((c) => ({
    name: c.name,
    type: typeLabel(c),
    category: c.parent?.name ?? null,
  }));

  const existingKeys = new Set(channels.map((c) => normalizeKey(c.name)).filter(Boolean));
  const takenNames = new Set(channels.map((c) => c.name.toLowerCase()));

  let recommendations;
  try {
    recommendations = await generateNewChannels(aiService, {
      existing,
      theme,
      emoji,
      stats: { members: guild.memberCount, roles: guild.roles?.cache?.size },
    });
  } catch (err) {
    logger.warn(`[setup:new] AI failed: ${err?.code || err?.message || err}`);
    return interaction.editReply({
      embeds: [errorEmbed('❌ Analysis failed', err?.code === 'AI_INVALID_JSON'
        ? 'AI returned invalid JSON. Try again.'
        : `AI unreachable: ${err?.message || 'error'}`)],
    });
  }

  if (recommendations.length === 0) {
    return interaction.editReply({
      embeds: [infoEmbed('🧩 No new channels', 'AI sees no missing channels for this theme.')],
    });
  }

  const created = [];
  const skipped = [];
  const failed = [];
  const categoryByName = new Map();

  for (const c of channels) {
    if (c.type === ChannelType.GuildCategory) categoryByName.set(normalizeKey(c.name), c);
  }

  const list = recommendations.slice(0, MAX_NEW_CHANNELS);
  let done = 0;

  // Kategori lebih dulu supaya channel bisa langsung masuk ke parent-nya
  list.sort((a, b) => (a.type === 'category' ? -1 : 0) - (b.type === 'category' ? -1 : 0));

  for (const rec of list) {
    done++;
    const key = normalizeKey(rec.name);

    if (isDuplicate(key, existingKeys)) {
      skipped.push(`${rec.name} (duplikat)`);
      await interaction.editReply({ embeds: [progressEmbed(theme, emoji, done, list.length, rec.name)] }).catch(() => {});
      continue;
    }

    const type = TYPE_MAP[rec.type] || ChannelType.GuildText;

    if (!meCan(guild, type)) {
      skipped.push(`${rec.name} (bot lacks permission for ${rec.type})`);
      continue;
    }

    let parent = null;
    if (rec.category && rec.type !== 'category') {
      const parentKey = normalizeKey(rec.category);
      const found = categoryByName.get(parentKey)
        || channels.find((c) => c.type === ChannelType.GuildCategory && normalizeKey(c.name) === parentKey);
      parent = found ?? null;
    }

    const name = uniqueName(rec.name, takenNames, true);
    const payload = { name, type };
    if (parent) payload.parent = parent.id;
    if (rec.topic && (type === ChannelType.GuildText || type === ChannelType.GuildAnnouncement || type === ChannelType.GuildForum)) {
      payload.topic = rec.topic;
    }

    try {
      const channel = await withDiscordRetry(
        () => guild.channels.create({ ...payload, reason: `Setup (${theme}) by ${interaction.user?.tag || 'admin'}` }),
        { logger }
      );
      created.push(`#${channel.name}${parent ? ` → ${parent.name}` : ''}`);
      existingKeys.add(normalizeKey(channel.name));
      if (channel.type === ChannelType.GuildCategory) categoryByName.set(normalizeKey(channel.name), channel);
    } catch (err) {
      failed.push(`${rec.name} (${err?.code === 50013 ? 'missing permission' : (err?.message || 'error')})`);
      logger.warn(`[setup:new] failed to create ${rec.name}: ${err?.code || err?.message || err}`);
    }

    await interaction.editReply({ embeds: [progressEmbed(theme, emoji, done, list.length, name)] }).catch(() => {});
    await sleep(PACING_MS);
  }

  const embed = okEmbed('🧩 Setup done — new channels', `Theme **${theme}** · emoji **${emoji ? 'on' : 'off'}**`);
  addField(embed, 'AI suggestions', String(list.length), true);
  addField(embed, 'Created', String(created.length), true);
  addField(embed, 'Skipped', String(skipped.length), true);
  if (created.length) addField(embed, 'New channels', created.slice(0, 20).join('\n').slice(0, 1000), false);
  if (skipped.length) addField(embed, 'Skipped', skipped.slice(0, 10).join('\n').slice(0, 1000), false);
  if (failed.length) {
    embed.setColor(0xf1c40f);
    addField(embed, 'Failed', failed.slice(0, 10).join('\n').slice(0, 1000), false);
  }

  logger.info(`[slash] /setup new type=${theme} emoji=${emoji} — dibuat ${created.length}/${list.length}`);
  return interaction.editReply({ embeds: [embed] });
}

function meCan(guild, type) {
  const me = guild.members?.me;
  if (!me?.permissions) return true;
  return me.permissions.has(PermissionFlagsBits.ManageChannels) && me.permissions.has(requestedBit(type) === PermissionFlagsBits.SendMessages
    ? PermissionFlagsBits.ViewChannel
    : PermissionFlagsBits.ManageChannels);
}

/* ─────────────────────── option:all ─────────────────────── */

async function runRenameAll(interaction, ctx, { guild, theme, emoji }) {
  const { logger, aiService } = ctx;

  // Hanya channel — kategori, role, dan pengaturan server tidak disentuh
  const targets = [...guild.channels.cache.values()]
    .filter((c) => c.type !== ChannelType.GuildCategory && typeof c.setName === 'function')
    .slice(0, MAX_RENAME_CHANNELS)
    .map((c) => ({ id: c.id, name: c.name, type: typeLabel(c), ref: c }));

  if (targets.length === 0) {
    return interaction.editReply({
      embeds: [infoEmbed('🧩 No channels', 'No channels to rename on this server.')],
    });
  }

  let nameMap;
  try {
    nameMap = await generateChannelRenames(aiService, {
      channels: targets.map(({ id, name, type }) => ({ id, name, type })),
      theme,
      emoji,
    });
  } catch (err) {
    logger.warn(`[setup:all] AI failed: ${err?.code || err?.message || err}`);
    return interaction.editReply({
      embeds: [errorEmbed('❌ Name generation failed', err?.code === 'AI_INVALID_JSON'
        ? 'AI returned invalid JSON. Try again.'
        : `AI unreachable: ${err?.message || 'error'}`)],
    });
  }

  if (nameMap.size === 0) {
    return interaction.editReply({
      embeds: [errorEmbed('❌ Name generation failed', 'AI returned no usable names.')],
    });
  }

  const taken = new Set(targets.map((t) => t.name.toLowerCase()));
  const renamed = [];
  const skipped = [];
  const failed = [];
  let done = 0;

  for (const target of targets) {
    done++;
    const proposed = nameMap.get(target.id);
    if (!proposed) { skipped.push(`${target.name} (no name from AI)`); continue; }

    const current = target.ref.name;
    const finalName = proposed === current ? proposed : uniqueName(proposed, new Set([...taken].filter((n) => n !== current.toLowerCase())), true);
    if (finalName === current) { skipped.push(`${current} (unchanged)`); continue; }

    try {
      await withDiscordRetry(() => target.ref.setName(finalName, `Setup (${theme}) by ${interaction.user?.tag || 'admin'}`), { logger });
      taken.delete(current.toLowerCase());
      taken.add(finalName.toLowerCase());
      renamed.push(`${current} → ${finalName}`);
    } catch (err) {
      failed.push(`${current} (${err?.code === 50013 ? 'missing permission' : (err?.message || 'error')})`);
      logger.warn(`[setup:all] failed to rename ${target.id}: ${err?.code || err?.message || err}`);
    }

    if (done % 3 === 0) {
      await interaction.editReply({ embeds: [progressEmbed(theme, emoji, done, targets.length, finalName)] }).catch(() => {});
    }
    await sleep(PACING_MS);
  }

  const embed = okEmbed('🧩 Setup done — channel names', `Theme **${theme}** · emoji **${emoji ? 'on' : 'off'}**`);
  addField(embed, 'Target', String(targets.length), true);
  addField(embed, 'Renamed', String(renamed.length), true);
  addField(embed, 'Skipped', String(skipped.length), true);
  if (renamed.length) addField(embed, 'Perubahan', renamed.slice(0, 15).map((r) => `• ${r}`).join('\n').slice(0, 1000), false);
  if (skipped.length) addField(embed, 'Skipped', skipped.slice(0, 8).join('\n').slice(0, 1000), false);
  if (failed.length) {
    embed.setColor(0xf1c40f);
    addField(embed, 'Failed', failed.slice(0, 8).join('\n').slice(0, 1000), false);
  }

  logger.info(`[slash] /setup all type=${theme} emoji=${emoji} — ${renamed.length}/${targets.length} renamed`);
  return interaction.editReply({ embeds: [embed] });
}
