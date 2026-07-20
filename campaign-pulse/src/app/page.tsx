import { getPulseData, type DailySpendPoint } from '@/lib/synter';

// Fetch fresh data on every request. This also means `next build` never
// calls the Synter API, so the project builds cleanly without an API key.
export const dynamic = 'force-dynamic';

const usd = (value: number | null) =>
  value === null ? '-' : value.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const int = (value: number | null) => (value === null ? '-' : value.toLocaleString('en-US'));

/** Inline SVG sparkline. No chart library, just a polyline over the series. */
function Sparkline({ points }: { points: DailySpendPoint[] }) {
  if (points.length < 2) return <p className="subtitle">Not enough daily spend data yet.</p>;

  const width = 600;
  const height = 80;
  const pad = 6;
  const max = Math.max(...points.map((p) => p.spend), 1);
  const step = (width - pad * 2) / (points.length - 1);
  const coords = points
    .map((p, i) => `${(pad + i * step).toFixed(1)},${(height - pad - (p.spend / max) * (height - pad * 2)).toFixed(1)}`)
    .join(' ');

  return (
    <svg
      className="sparkline"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`Daily spend over the last ${points.length} days`}
    >
      <polyline points={coords} fill="none" stroke="#5b8def" strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
}

export default async function Page() {
  const pulse = await getPulseData();

  return (
    <main>
      <h1>Campaign Pulse</h1>
      <p className="subtitle">Enabled campaigns and the last 7 days, from the Synter API.</p>

      {!pulse.configured ? (
        <div className="notice">
          <p>
            <strong>No API key configured.</strong>
          </p>
          <p style={{ marginTop: 8 }}>
            Copy <code>.env.example</code> to <code>.env.local</code> and set{' '}
            <code>SYNTER_API_KEY</code> to the key from{' '}
            <a href="https://syntermedia.ai/developer" style={{ color: '#5b8def' }}>
              syntermedia.ai/developer
            </a>
            , then restart the dev server.
          </p>
        </div>
      ) : (
        <>
          <div className="cards">
            <div className="card">
              <div className="label">Spend (7d)</div>
              <div className="value">{usd(pulse.totals.spend)}</div>
            </div>
            <div className="card">
              <div className="label">Impressions</div>
              <div className="value">{int(pulse.totals.impressions)}</div>
            </div>
            <div className="card">
              <div className="label">Clicks</div>
              <div className="value">{int(pulse.totals.clicks)}</div>
            </div>
            <div className="card">
              <div className="label">Conversions</div>
              <div className="value">{int(pulse.totals.conversions)}</div>
            </div>
          </div>

          <h2 className="section-title">Daily spend, last 7 days</h2>
          <div className="card">
            <Sparkline points={pulse.dailySpend} />
          </div>

          <h2 className="section-title">Enabled campaigns</h2>
          {pulse.campaigns.length === 0 ? (
            <div className="notice">
              No campaign data came back. Connect an ad account at syntermedia.ai and check back after
              your first sync.
            </div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Campaign</th>
                    <th>Platform</th>
                    <th>Status</th>
                    <th className="num">Impressions</th>
                    <th className="num">Clicks</th>
                    <th className="num">Spend</th>
                    <th className="num">Conversions</th>
                  </tr>
                </thead>
                <tbody>
                  {pulse.campaigns.map((row) => (
                    <tr key={`${row.platform}-${row.id}-${row.name}`}>
                      <td>{row.name}</td>
                      <td>{row.platform}</td>
                      <td>
                        <span className={`status${row.status === 'ENABLED' ? '' : ' paused'}`}>
                          {row.status}
                        </span>
                      </td>
                      <td className="num">{int(row.impressions)}</td>
                      <td className="num">{int(row.clicks)}</td>
                      <td className="num">{usd(row.spend)}</td>
                      <td className="num">{int(row.conversions)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {pulse.errors.length > 0 && (
            <div className="errors">
              {pulse.errors.map((message) => (
                <p key={message}>{message}</p>
              ))}
            </div>
          )}
        </>
      )}
    </main>
  );
}
