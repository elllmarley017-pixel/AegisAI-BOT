'use strict';

/**
 * /rerole — ubah nama role memakai AI.
 * role: role tertentu · all: true → seluruh role yang bisa diedit.
 * type: elegant | gamer | coding · emoji: on | off
 */

const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const { okEmbed, errorEmbed, infoEmbed, addField } = require('../utils/embeds');
const { withDiscordRetry, sleep } = require('../utils/retry');
const { generateRoleNames, uniqueName } = require('../services/aiNameGenerator');

const MAX_ROLES = 60;
const PACING_MS = 250;

function canUse(perms) {
  return Boolean(perms?.has?.(PermissionFlagsBits.Administrator) || perms?.has?.(PermissionFlagsBits.ManageRoles));
}

function progressEmbed(theme, emoji, done, total, current) {
  return infoEmbed(
    '🎭 Rerole — applying',
    `Renaming roles… **${done}/${total}**`
  ).addFields(
    { name: 'Theme', value: `\`${theme}\``, inline: true },
    { name: 'Emoji', value: `\`${emoji ? 'on' : 'off'}\``, inline: true },
    { name: 'Terakhir', value: current ? `\`${current.slice(0, 80)}\`` : '—', inline: true },
  );
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('rerole')
    .setDescription('Rename roles with AI to match a theme')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .setDMPermission(false)
    // Discord mewajibkan opsi required berada sebelum opsi opsional
    .addStringOption((opt) => opt
      .setName('type')
      .setDescription('Theme')
      .setRequired(true)
      .addChoices(
        { name: 'elegant', value: 'elegant' },
        { name: 'gamer', value: 'gamer' },
        { name: 'coding', value: 'coding' },
      ))
    .addStringOption((opt) => opt
      .setName('emoji')
      .setDescription('Add emoji to role names')
      .setRequired(true)
      .addChoices({ name: 'on', value: 'on' }, { name: 'off', value: 'off' }))
    .addRoleOption((opt) => opt.setName('role').setDescription('Single role to rename'))
    .addBooleanOption((opt) => opt.setName('all').setDescription('true = rename all roles the bot can edit')),

  async execute(interaction, ctx) {
    const { client, logger, aiService } = ctx;
    const ephemeral = MessageFlags.Ephemeral;

    /* 1. izin pengguna */
    if (!canUse(interaction.memberPermissions)) {
      return interaction.reply({
        embeds: [errorEmbed('❌ Access denied', 'Requires **Manage Roles** or **Administrator**.')],
        flags: ephemeral,
      });
    }

    const guild = interaction.guild;
    const me = guild?.members?.me;

    /* 2. izin bot */
    if (!me?.permissions?.has?.(PermissionFlagsBits.ManageRoles)) {
      return interaction.reply({
        embeds: [errorEmbed('❌ Missing permission', 'Grant the bot **Manage Roles** and retry.')],
        flags: ephemeral,
      });
    }

    const roleOpt = interaction.options.getRole('role');
    const all = interaction.options.getBoolean('all') === true;
    const theme = interaction.options.getString('type', true);
    const emoji = interaction.options.getString('emoji', true) === 'on';

    if (!roleOpt && !all) {
      return interaction.reply({
        embeds: [errorEmbed('❌ No target', 'Pick a `role` or set `all: true`.')],
        flags: ephemeral,
      });
    }

    /* 3. tentukan target */
    const botTop = me.roles?.highest?.position ?? 0;
    const editable = (role) => Boolean(role)
      && role.id !== guild.id                 // @everyone tidak bisa diubah
      && !role.managed                        // role bot/integrasi
      && role.position < botTop;              // hierarki: harus di bawah role bot

    let targets;
    if (all) {
      targets = [...guild.roles.cache.values()].filter(editable).slice(0, MAX_ROLES);
    } else {
      const role = guild.roles.cache.get(roleOpt.id) || roleOpt;
      if (!editable(role)) {
        const why = role.id === guild.id ? '@everyone cannot be renamed.'
          : role.managed ? 'Managed roles (bot/integration) cannot be renamed.'
            : "Role is above the bot's highest role.";
        return interaction.reply({
          embeds: [errorEmbed('❌ Role not editable', why)],
          flags: ephemeral,
        });
      }
      targets = [role];
    }

    if (targets.length === 0) {
      return interaction.reply({
        embeds: [errorEmbed('❌ No roles', 'No roles the bot can edit on this server.')],
        flags: ephemeral,
      });
    }

    /* 4. defer + progress */
    await interaction.deferReply({ flags: ephemeral });
    await interaction.editReply({ embeds: [progressEmbed(theme, emoji, 0, targets.length, null)] });

    /* 5. minta nama dari AI */
    let nameMap;
    try {
      nameMap = await generateRoleNames(aiService, {
        roles: targets.map((r) => ({ id: r.id, name: r.name })),
        theme,
        emoji,
      });
    } catch (err) {
      logger.warn(`[rerole] AI failed: ${err?.code || err?.message || err}`);
      return interaction.editReply({
        embeds: [errorEmbed('❌ Name generation failed', `AI returned no valid names. ${err?.message || ''}`.trim())],
      });
    }

    if (nameMap.size === 0) {
      return interaction.editReply({
        embeds: [errorEmbed('❌ Name generation failed', 'AI returned no usable role names.')],
      });
    }

    /* 6. terapkan */
    const taken = new Set(
      [...guild.roles.cache.values()]
        .filter((r) => !targets.some((t) => t.id === r.id))
        .map((r) => r.name.toLowerCase())
    );

    const renamed = [];
    const skipped = [];
    const failed = [];
    let lastEdit = Date.now();

    for (let i = 0; i < targets.length; i++) {
      const role = targets[i];
      const proposed = nameMap.get(role.id);
      if (!proposed) { skipped.push(`${role.name} (no name from AI)`); continue; }

      const finalName = uniqueName(proposed, taken, false);
      if (finalName === role.name) { skipped.push(`${role.name} (unchanged)`); continue; }

      try {
        await withDiscordRetry(() => role.setName(finalName, `Rerole (${theme}) by ${interaction.user?.tag || 'admin'}`), { logger });
        renamed.push(`${role.name} → ${finalName}`);
      } catch (err) {
        failed.push(`${role.name} (${err?.code === 50013 ? 'missing permission' : (err?.message || 'error')})`);
        logger.warn(`[rerole] failed to rename ${role.id}: ${err?.code || err?.message || err}`);
      }

      if (Date.now() - lastEdit > 2500) {
        lastEdit = Date.now();
        await interaction.editReply({ embeds: [progressEmbed(theme, emoji, i + 1, targets.length, finalName)] }).catch(() => {});
      }
      await sleep(PACING_MS);
    }

    /* 7. hasil akhir */
    const summary = okEmbed('🎭 Rerole done', `Theme **${theme}** · emoji **${emoji ? 'on' : 'off'}**`);
    addField(summary, 'Targets', String(targets.length), true);
    addField(summary, 'Renamed', String(renamed.length), true);
    addField(summary, 'Skipped', String(skipped.length), true);
    if (renamed.length) addField(summary, 'Perubahan', renamed.slice(0, 15).map((r) => `• ${r}`).join('\n').slice(0, 1000), false);
    if (skipped.length) addField(summary, 'Skipped', skipped.slice(0, 8).map((r) => `• ${r}`).join('\n').slice(0, 1000), false);
    if (failed.length) addField(summary, 'Failed', failed.slice(0, 8).map((r) => `• ${r}`).join('\n').slice(0, 1000), false);

    if (failed.length) summary.setColor(0xf1c40f); // kuning bila ada yang gagal

    logger.info(`[slash] /rerole ${all ? 'all' : roleOpt.id} type=${theme} emoji=${emoji} — ${renamed.length}/${targets.length} renamed`);
    return interaction.editReply({ embeds: [summary] });
  },
};
