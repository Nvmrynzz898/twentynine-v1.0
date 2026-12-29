// Hands out short-lived relay (TURN) keys, so the permanent key never reaches the public page.
// The origin check stops other websites, not a determined person: watch usage in the Cloudflare dashboard.
interface Env { TURN_KEY_ID: string; TURN_API_TOKEN: string }

const ORIGINS = ['https://nvmrynzz898.github.io'];
const LIFE = 86_400; // seconds. Longer than any match; pages refresh hourly.

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const origin = req.headers.get('Origin') ?? '';
    if (!ORIGINS.includes(origin)) return new Response('Not allowed', { status: 403 });
    const headers = { 'Access-Control-Allow-Origin': origin, 'Cache-Control': 'no-store', Vary: 'Origin' };
    if (req.method !== 'GET') return new Response('Use GET', { status: 405, headers });

    const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.TURN_API_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: LIFE }),
    });
    if (!r.ok) return new Response('Relay unavailable', { status: 502, headers });
    const { iceServers } = (await r.json()) as { iceServers: { urls: string | string[] }[] };
    // Browsers block port 53, and waiting for it slows joining down.
    const usable = iceServers
      .map((s) => ({ ...s, urls: [s.urls].flat().filter((u) => !/:53(\?|$)/.test(u)) }))
      .filter((s) => s.urls.length);
    return Response.json({ iceServers: usable }, { headers });
  },
};
