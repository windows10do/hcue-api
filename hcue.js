import { sql } from "@vercel/postgres";

let matches = {};
let guestCounter = 1;

function makeID(prefix) {
  return prefix + "-" + Math.random().toString(36).substring(2, 10);
}
function makeGuestName() {
  return "guest" + guestCounter++;
}

async function getUsernameFromSession(token) {
  if (!token) return null;
  const { rows } = await sql`SELECT username FROM sessions WHERE token = ${token}`;
  return rows[0]?.username || null;
}

export default async function handler(req, res) {
  const { method } = req;
  const url = new URL(req.url, "http://dummy");

  // ---------- Account Create ----------
  if (method === "POST" && url.pathname === "/api/hcue/account/create") {
    const { username, password } = req.body || {};
    if (!username || !password) return res.json({ error: "missing_fields" });

    try {
      await sql`INSERT INTO accounts (username, password) VALUES (${username}, ${password})`;
      return res.json({ status: "ok" });
    } catch (e) {
      if (e.code === "23505") return res.json({ error: "username_taken" });
      return res.json({ error: "db_error" });
    }
  }

  // ---------- Login ----------
  if (method === "POST" && url.pathname === "/api/hcue/account/login") {
    const { username, password } = req.body || {};
    if (!username || !password) return res.json({ error: "missing_fields" });

    const { rows } =
      await sql`SELECT * FROM accounts WHERE username=${username} AND password=${password}`;

    if (!rows.length) return res.json({ error: "invalid_credentials" });

    const token = makeID("SESSION");
    await sql`INSERT INTO sessions (token, username) VALUES (${token}, ${username})`;

    return res.json({ status: "ok", session: token });
  }

  // ---------- Validate ----------
  if (method === "GET" && url.pathname === "/api/hcue/account/validate") {
    const session = url.searchParams.get("session");
    const username = await getUsernameFromSession(session);
    if (!username) return res.json({ valid: false });
    return res.json({ valid: true, username });
  }

  // ---------- Daily ----------
  if (method === "GET" && url.pathname === "/api/hcue/daily") {
    const today = new Date().toISOString().slice(0, 10);
    const seed = parseInt(today.replace(/-/g, ""), 10) % 100000;

    const regions = [
      "Hashtown","Deadtown","Center Planet","Digital Village",
      "Electronic Land","Chaos Cave","Glacial Caves of Ritual",
      "The Desert","The Volcanos","Neon Grid","Binary Forest",
      "Crystal Orbit","Echo Station"
    ];
    const region = regions[seed % regions.length];

    const mods = [
      "double_enemies","low_heal","fast_enemies",
      "extra_orbs","no_heal","fireballs_everywhere"
    ];
    const modifiers = [mods[seed % mods.length], mods[(seed + 3) % mods.length]];

    return res.json({ date: today, seed, region, modifiers });
  }

  // ---------- Events ----------
  if (method === "GET" && url.pathname === "/api/hcue/events") {
    const today = new Date().toISOString().slice(0, 10);
    return res.json({
      active: [
        { name: "Volcano Week", modifier: "fireballs_everywhere", starts: today, expires: "2026-03-01" },
        { name: "Binary Storm", modifier: "fast_enemies", starts: today, expires: "2026-03-05" }
      ]
    });
  }

  // ---------- Multiplayer ----------
  if (method === "POST" && url.pathname === "/api/hcue/match/create") {
    const { session } = req.body || {};
    let username = await getUsernameFromSession(session);
    if (!username) username = makeGuestName();

    const match_id = makeID("M");
    matches[match_id] = {
      host: username,
      guest: null,
      states: {},
      last_sync: Date.now()
    };

    return res.json({ match_id, host: username, status: "waiting" });
  }

  if (method === "POST" && url.pathname === "/api/hcue/match/join") {
    const { match_id, session } = req.body || {};
    const match = matches[match_id];
    if (!match) return res.json({ error: "match_not_found" });

    let username = await getUsernameFromSession(session);
    if (!username) username = makeGuestName();

    if (match.guest && match.guest !== username)
      return res.json({ error: "match_full" });

    match.guest = username;
    match.last_sync = Date.now();

    return res.json({ match_id, host: match.host, guest: match.guest, status: "ready" });
  }

  if (method === "POST" && url.pathname === "/api/hcue/match/sync") {
    const { match_id, session, state } = req.body || {};
    const match = matches[match_id];
    if (!match) return res.json({ error: "match_not_found" });

    let username = await getUsernameFromSession(session);
    if (!username) username = makeGuestName();

    if (match.host !== username && match.guest !== username) {
      if (!match.guest) match.guest = username;
      else return res.json({ error: "not_in_match" });
    }

    match.states[username] = state || {};
    match.last_sync = Date.now();

    const opponentName = username === match.host ? match.guest : match.host;
    const opponentState = opponentName ? match.states[opponentName] || null : null;

    return res.json({ opponent: opponentState, opponent_name: opponentName || null });
  }

  if (method === "POST" && url.pathname === "/api/hcue/match/leave") {
    const { match_id } = req.body || {};
    delete matches[match_id];
    return res.json({ status: "deleted" });
  }

  return res.status(404).json({ error: "not_found" });
}

// Cleanup
setInterval(() => {
  const now = Date.now();
  for (const id in matches) {
    if (now - matches[id].last_sync > 10000) delete matches[id];
  }
}, 5000);
