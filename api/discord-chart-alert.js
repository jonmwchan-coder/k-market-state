'use strict';

const { timingSafeEqual } = require('node:crypto');

const presets = {
  aoi: { title: 'PRICE AT AOI', icon: '🎯', color: 0xa855f7, minutes: 5, bars: 48 },
  breakout: { title: 'BULLISH BREAKOUT', icon: '🚀', color: 0x22c55e, minutes: 5, bars: 36 },
  breakdown: { title: 'BEARISH BREAKDOWN', icon: '📉', color: 0xef4444, minutes: 5, bars: 36 },
  tp: { title: 'TAKE PROFIT', icon: '💰', color: 0xeab308, minutes: 5, bars: 24 },
};

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).end();
  }

  const secret = process.env.TV_RELAY_SECRET;
  const key = req.query?.key;
  if (!secret || typeof key !== 'string' || Buffer.byteLength(key) !== Buffer.byteLength(secret) ||
      !timingSafeEqual(Buffer.from(key), Buffer.from(secret))) {
    return res.status(401).end();
  }

  const discordUrl = process.env.DISCORD_WEBHOOK_URL;
  const chartKey = process.env.CHART_IMG_API_KEY;
  if (!/^https:\/\/discord\.com\/api\/webhooks\/\d+\/[\w-]+$/.test(discordUrl || '') || !chartKey) {
    return res.status(503).json({ error: 'Missing or invalid relay configuration' });
  }

  const alert = req.body;
  const preset = Object.hasOwn(presets, alert?.preset) ? presets[alert.preset] : null;
  const firedAt = Date.parse(alert?.triggered_at);
  if (!preset || typeof alert.symbol !== 'string' ||
      !/^[A-Z0-9_.-]{1,35}:[A-Z0-9_.!/+@-]{1,70}$/i.test(alert.symbol) ||
      !Number.isFinite(firedAt) ||
      !['string', 'number'].includes(typeof alert.price) ||
      !/^-?\d+(\.\d+)?$/.test(String(alert.price)) ||
      !Number.isFinite(Number(alert.price))) {
    return res.status(400).json({ error: 'Invalid alert payload' });
  }

  const { waitUntil } = await import('@vercel/functions');
  waitUntil(deliver(alert, preset, firedAt, discordUrl, chartKey));
  return res.status(202).json({ accepted: true });
};

async function deliver(alert, preset, firedAt, discordUrl, chartKey) {
  let stage = 'Discord post';
  try {
    const ticker = alert.symbol.split(':')[1];
    const embed = {
      title: `${preset.icon} ${ticker} — ${preset.title}`,
      description: `**${alert.price}** • ${preset.minutes}m chart`,
      color: preset.color,
    };
    const posted = await fetch(`${discordUrl}?wait=true`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ embeds: [embed], allowed_mentions: { parse: [] } }),
      signal: AbortSignal.timeout(7000),
    });
    if (!posted.ok) return logFailure(stage, posted.status);
    const message = await posted.json();
    if (!/^\d+$/.test(message.id)) return logFailure(stage, 'missing message ID');

    stage = 'Chart-IMG render';
    const chart = await fetch('https://api.chart-img.com/v2/tradingview/advanced-chart', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': chartKey },
      body: JSON.stringify({
        symbol: alert.symbol,
        interval: `${preset.minutes}m`,
        style: 'candle',
        theme: 'dark',
        width: 640,
        height: 360,
        format: 'png',
        timezone: 'America/Toronto',
        range: {
          from: new Date(firedAt - preset.minutes * preset.bars * 60_000).toISOString(),
          to: new Date(firedAt).toISOString(),
        },
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (!chart.ok) return logFailure(stage, chart.status);
    if (!chart.headers.get('content-type')?.startsWith('image/png')) {
      return logFailure(stage, 'unexpected response type');
    }

    stage = 'Discord image update';
    const form = new FormData();
    form.append('payload_json', JSON.stringify({
      embeds: [{ ...embed, image: { url: 'attachment://chart.png' } }],
      attachments: [{ id: 0, filename: 'chart.png' }],
    }));
    form.append('files[0]', await chart.blob(), 'chart.png');

    const edited = await fetch(`${discordUrl}/messages/${message.id}`, {
      method: 'PATCH',
      body: form,
      signal: AbortSignal.timeout(7000),
    });
    if (!edited.ok) logFailure(stage, edited.status);
  } catch (error) {
    const reason = error?.name === 'TimeoutError' ? 'timeout' : 'request failed';
    logFailure(stage, reason);
  }
}

function logFailure(stage, status) {
  console.error('Discord chart alert delivery failed', { stage, status });
}
