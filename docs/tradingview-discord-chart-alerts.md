# TradingView alerts with Discord chart snapshots

The relay lives at [api/discord-chart-alert.js](../api/discord-chart-alert.js) and runs in the Market State Vercel project. It posts a colored Discord banner and then adds a candlestick image to the same message using Chart-IMG.

## Set up a TradingView alert

1. Set the trigger condition as usual. The trigger timeframe and snapshot timeframe are independent.
2. Under **Notifications → Webhook URL**, enter `https://k-market-state.vercel.app/api/discord-chart-alert?key=YOUR_RELAY_SECRET`. Replace the placeholder with the value stored as `TV_RELAY_SECRET` in Vercel. Keep the full URL private.
3. In **Message**, paste one of the payloads below. TradingView fills the symbol, timestamp, and price placeholders when it fires.
4. Save the message as a TradingView alert preset if you want to reuse it. The preset does not save the webhook URL, so check the URL on each new alert.

### Swing — 10m chart, 50-candle lookback

```json
{
  "preset": "aoi",
  "chart_profile": "swing",
  "symbol": "{{exchange}}:{{ticker}}",
  "triggered_at": "{{timenow}}",
  "price": "{{close}}"
}
```

### Day Trade — 1m chart, 50-candle lookback

```json
{
  "preset": "aoi",
  "chart_profile": "day",
  "symbol": "{{exchange}}:{{ticker}}",
  "triggered_at": "{{timenow}}",
  "price": "{{close}}"
}
```

### Custom example — 5m chart, 30-candle lookback

```json
{
  "preset": "aoi",
  "chart_profile": "swing",
  "chart_minutes": 5,
  "chart_candles": 30,
  "symbol": "{{exchange}}:{{ticker}}",
  "triggered_at": "{{timenow}}",
  "price": "{{close}}"
}
```

## Settings you can edit in TradingView

| Field | Values |
| --- | --- |
| `preset` | `aoi` (purple), `breakout` (green), `breakdown` (red), or `tp` (gold). |
| `chart_profile` | `swing` or `day`. Defaults to `day` when omitted. |
| `chart_minutes` | Optional override. Supported values are `1`, `3`, `5`, `10`, `15`, `30`, `45`, `60`, `65`, `120`, `180`, `240`, `360`, `480`, `720`, and `1440` (1D). Symbol and data coverage depend on Chart-IMG. |
| `chart_session` | Optional `extended` or `regular`. Intraday charts on supported US stock exchanges request extended hours by default. Availability depends on the symbol and Chart-IMG data. |
| `chart_candles` | Optional override. Use a whole number from `1` to `200`. |

`chart_minutes: 65` requests a 1-hour image, labeled **1h chart (65m requested)**, because Chart-IMG has no native 65-minute interval. The TradingView trigger can stay on 65 minutes.

Enter numeric overrides without quotes. You can change either override independently without a deployment. The relay calculates the lookback as timeframe × candle count, ending at the alert time. At 5m, 30 candles means 150 minutes and 200 means 16 hours 40 minutes. Session breaks can reduce the number of actual candles shown. For example, `chart_minutes: 1440` with `chart_candles: 30` requests daily candles over 30 calendar days, which includes weekends and holidays.

## Troubleshooting

- **TradingView reports 401** — Check the `key` in the webhook URL against `TV_RELAY_SECRET`.
- **TradingView reports 400** — Check the JSON, preset and profile names, numeric overrides, and placeholders.
- **TradingView reports 503** — Check the production variables `DISCORD_WEBHOOK_URL` and `CHART_IMG_API_KEY` in Vercel.
- **TradingView accepts the alert, but the banner or chart is missing** — Open Market State’s Vercel logs and search for `Discord chart alert delivery failed`. The log identifies the Discord post, Chart-IMG render, or Discord image update stage. The banner can arrive before the image.
- **After setup** — Trigger one temporary TradingView alert and confirm both the banner and image appear. Test the symbols you plan to use, including any options or futures contracts.
