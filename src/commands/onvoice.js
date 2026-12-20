'use strict';

/**
 * /onvoice channel:<voice>
 * Bot bergabung ke voice channel dan bertahan 24 jam.
 * Tidak ada reconnect otomatis bila terputus.
 */

const { SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags } = require('discord.js');
const { okEmbed, errorEmbed, addField } = require('../utils/embeds');

const ALLOWED = [
  PermissionFlagsBits.Administrator,
  PermissionFlagsBits.ManageGuild,
  PermissionFlagsBits.ManageChannels,
  PermissionFlagsBits.MoveMembers,
];

function allowed(perms) {
  return ALLOWED.some((flag) => perms?.has?.(flag));
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('onvoice')
    .setDescription('Join a voice channel for 24 hours.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .setDMPermission(false)
    .addChannelOption((opt) => opt
      .setName('channel')
      .setDescription('Target voice channel')
      .setRequired(true)
      .addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice)),

  async execute(interaction, ctx) {
    const { client, voiceManager, logger } = ctx;

    if (!allowed(interaction.memberPermissions)) {
      return interaction.reply({
        embeds: [errorEmbed('❌ Access denied', 'Requires **Manage Channels**, **Move Members**, or **Administrator**.')],
        flags: MessageFlags.Ephemeral,
      });
    }

    const channel = interaction.options.getChannel('channel', true);

    if (!channel || (typeof channel.isVoiceBased === 'function' && !channel.isVoiceBased())) {
      return interaction.reply({
        embeds: [errorEmbed('❌ Invalid channel', 'Pick a voice channel.')],
        flags: MessageFlags.Ephemeral,
      });
    }
    if (channel.guildId && channel.guildId !== interaction.guildId) {
      return interaction.reply({
        embeds: [errorEmbed('❌ Invalid channel', 'Voice channel must be on this server.')],
        flags: MessageFlags.Ephemeral,
      });
    }

    // Cek izin bot di voice channel
    const botPerms = typeof channel.permissionsFor === 'function' ? channel.permissionsFor(client.user) : null;
    if (botPerms) {
      const missing = [];
      if (!botPerms.has(PermissionFlagsBits.ViewChannel)) missing.push('View Channel');
      if (!botPerms.has(PermissionFlagsBits.Connect)) missing.push('Connect');
      if (!botPerms.has(PermissionFlagsBits.Speak)) missing.push('Speak');
      if (missing.length > 0) {
        return interaction.reply({
          embeds: [errorEmbed('❌ Missing permission', `Insufficient permission in <#${channel.id}>: **${missing.join(', ')}**.`)],
          flags: MessageFlags.Ephemeral,
        });
      }
    }

    await interaction.deferReply();

    try {
      const { replaced } = await voiceManager.join({
        guild: interaction.guild,
        channel,
        notifyChannel: interaction.channel,
      });

      const embed = okEmbed('🔊 Bot joins voice channel', `Bot enters <#${channel.id}> and will stay for **24 hours**.`);
      addField(embed, 'Channel', `<#${channel.id}>`, true);
      addField(embed, 'Duration', '24 hours', true);
      if (replaced && replaced !== channel.id) addField(embed, 'Notes', `Disconnected from <#${replaced}>.`, false);
      addField(embed, 'If disconnected', 'Bot does not reconnect automatically.', false);

      logger.info(`[slash] /onvoice <#${channel.id}> by ${interaction.user?.tag}`);
      return interaction.editReply({ embeds: [embed] });
    } catch (err) {
      logger.warn(`[onvoice] failed to join: ${err?.message || err}`);
      return interaction.editReply({
        embeds: [errorEmbed('❌ Join failed', `${err?.message || 'Unable to connect to voice channel.'}`)],
      });
    }
  },
};
