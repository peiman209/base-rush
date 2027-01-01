
export async function onRequestGet({ env }) {
  try {
    const { results } = await env.DB.prepare(
      `SELECT wallet, best_score, games_played
       FROM leaderboard
       ORDER BY best_score DESC
       LIMIT 50`
    ).all();

    return Response.json({ success: true, leaderboard: results });
  } catch (error) {
    return Response.json(
      { success: false, error: "Could not load leaderboard" },
      { status: 500 }
    );
  }
}

export async function onRequestPost({ request, env }) {
  try {
    const body = await request.json();
    const wallet = String(body.wallet || "").toLowerCase();
    const score = Number(body.score);

    if (!/^0x[a-f0-9]{40}$/.test(wallet)) {
      return Response.json(
        { success: false, error: "Invalid wallet address" },
        { status: 400 }
      );
    }

    if (!Number.isSafeInteger(score) || score < 0 || score > 1000000) {
      return Response.json(
        { success: false, error: "Invalid score" },
        { status: 400 }
      );
    }

    await env.DB.prepare(`
      INSERT INTO leaderboard (wallet, best_score, games_played)
      VALUES (?, ?, 1)
      ON CONFLICT(wallet) DO UPDATE SET
        best_score = MAX(best_score, excluded.best_score),
        games_played = games_played + 1,
        updated_at = CURRENT_TIMESTAMP
    `).bind(wallet, score).run();

    return Response.json({ success: true });
  } catch (error) {
    return Response.json(
      { success: false, error: "Could not save score" },
      { status: 500 }
    );
  }
}
