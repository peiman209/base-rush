import React, { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUp, Play, RotateCcw, Trophy, Zap } from "lucide-react";

const W = 720, H = 420;
const PLAYER_W = 34, PLAYER_H = 42;

export default function App() {
  const canvasRef = useRef(null);
  const gameRef = useRef(null);
  const [status, setStatus] = useState("ready");
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => Number(localStorage.getItem("base-rush-best") || 0));

  const start = useCallback(() => {
    gameRef.current = {
      player: { x: 92, y: H - 82, vy: 0, grounded: true },
      obstacles: [], coins: [], particles: [],
      frame: 0, score: 0, speed: 4.2, spawn: 0, coinSpawn: 30,
      ended: false, lastTime: 0
    };
    setScore(0);
    setStatus("playing");
  }, []);

  const jump = useCallback(() => {
    if (status === "ready" || status === "over") { start(); return; }
    const g = gameRef.current;
    if (status === "playing" && g?.player.grounded) {
      g.player.vy = -12.5;
      g.player.grounded = false;
    }
  }, [status, start]);

  useEffect(() => {
    const onKey = (e) => {
      if (["Space", "ArrowUp", "KeyW"].includes(e.code)) {
        e.preventDefault();
        if (!e.repeat) jump();
      }
      if (e.code === "Enter" && status !== "playing") start();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [jump, start, status]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    let raf;
    const draw = (t) => {
      const g = gameRef.current;
      ctx.clearRect(0, 0, W, H);

      // Background grid and horizon
      const bg = ctx.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, "#0b2450"); bg.addColorStop(1, "#071126");
      ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = "rgba(80,150,255,.10)"; ctx.lineWidth = 1;
      for (let x = 0; x < W; x += 36) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
      for (let y = 30; y < H; y += 36) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
      ctx.fillStyle = "#132b50"; ctx.fillRect(0, H - 40, W, 40);
      ctx.fillStyle = "#2d83ff"; ctx.fillRect(0, H - 42, W, 2);

      if (g && status === "playing" && !g.ended) {
        g.frame++;
        g.speed = Math.min(8.5, 4.2 + g.score / 900);
        g.player.vy += 0.62;
        g.player.y += g.player.vy;
        if (g.player.y >= H - 82) { g.player.y = H - 82; g.player.vy = 0; g.player.grounded = true; }

        g.spawn--;
        if (g.spawn <= 0) {
          const h = 28 + Math.random() * 28;
          g.obstacles.push({ x: W + 10, y: H - 42 - h, w: 24 + Math.random() * 15, h });
          g.spawn = Math.max(48, 92 - g.score / 65) + Math.random() * 35;
        }
        g.coinSpawn--;
        if (g.coinSpawn <= 0) {
          g.coins.push({ x: W + 10, y: H - 115 - Math.random() * 145, r: 10, spin: Math.random() * 6 });
          g.coinSpawn = 48 + Math.random() * 45;
        }
        g.obstacles.forEach(o => o.x -= g.speed);
        g.coins.forEach(c => { c.x -= g.speed; c.spin += .12; });
        g.obstacles = g.obstacles.filter(o => o.x + o.w > -5);
        g.coins = g.coins.filter(c => c.x + c.r > -5);

        const p = g.player;
        for (const o of g.obstacles) {
          if (p.x + PLAYER_W - 7 > o.x && p.x + 7 < o.x + o.w && p.y + PLAYER_H - 5 > o.y) {
            g.ended = true;
            setStatus("over");
            const finalScore = Math.floor(g.score);
            setScore(finalScore);
            setBest(old => {
              const next = Math.max(old, finalScore);
              localStorage.setItem("base-rush-best", String(next));
              return next;
            });
          }
        }
        for (const c of g.coins) {
          if (!c.taken && Math.hypot((p.x + PLAYER_W/2) - c.x, (p.y + PLAYER_H/2) - c.y) < 27) {
            c.taken = true; g.score += 100;
          }
        }
        g.score += .18;
        if (g.frame % 8 === 0) setScore(Math.floor(g.score));
      }

      // Coins
      if (g) for (const c of g.coins) if (!c.taken) {
        ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(Math.sin(c.spin) * .25);
        ctx.shadowBlur = 18; ctx.shadowColor = "#4b9dff";
        ctx.fillStyle = "#2f86ff"; ctx.beginPath(); ctx.arc(0, 0, c.r, 0, Math.PI*2); ctx.fill();
        ctx.strokeStyle = "#b9dcff"; ctx.lineWidth = 2; ctx.stroke();
        ctx.fillStyle = "#fff"; ctx.font = "bold 12px Arial"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText("B", 0, 1);
        ctx.restore();
      }

      // Obstacles
      if (g) for (const o of g.obstacles) {
        ctx.fillStyle = "#ff5578"; ctx.shadowBlur = 14; ctx.shadowColor = "#ff3e70";
        ctx.fillRect(o.x, o.y, o.w, o.h); ctx.shadowBlur = 0;
        ctx.fillStyle = "#ffc0cf"; ctx.fillRect(o.x + 5, o.y + 6, 4, o.h - 12);
      }

      // Player
      const py = g?.player.y ?? H - 82;
      ctx.save(); ctx.shadowBlur = 20; ctx.shadowColor = "#4b9dff";
      ctx.fillStyle = "#2f86ff"; ctx.beginPath(); ctx.roundRect(92, py, PLAYER_W, PLAYER_H, 10); ctx.fill();
      ctx.shadowBlur = 0; ctx.fillStyle = "#fff"; ctx.font = "bold 19px Arial"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText("B", 109, py + 22);
      ctx.restore();

      if (status !== "playing") {
        ctx.fillStyle = "rgba(3,10,25,.48)"; ctx.fillRect(0, 0, W, H);
        ctx.textAlign = "center";
        ctx.fillStyle = "#fff"; ctx.font = "800 34px system-ui";
        ctx.fillText(status === "over" ? "RUN OVER" : "READY TO RUSH?", W/2, 170);
        ctx.fillStyle = "#a9c8f5"; ctx.font = "16px system-ui";
        ctx.fillText(status === "over" ? "Tap restart or press space to try again" : "Collect blue tokens. Dodge the red blocks.", W/2, 204);
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [status]);

  return <main className="page">
    <header className="topbar">
      <a className="brand" href="#"><span className="base-mark">—</span> BASE RUSH</a>
      <span className="network"><i /> BUILT FOR BASE</span>
    </header>
    <section className="hero">
      <div className="eyebrow"><Zap size={14}/> THE ONCHAIN ARCADE</div>
      <h1>RUN THE <em>BASE</em>.</h1>
      <p>Collect blue. Dodge red. Beat your best.</p>
    </section>
    <section className="game-shell">
      <div className="stats">
        <div><small>SCORE</small><strong>{score.toLocaleString()}</strong></div>
        <div className="best"><Trophy size={16}/><span><small>PERSONAL BEST</small><strong>{best.toLocaleString()}</strong></span></div>
      </div>
      <canvas ref={canvasRef} width={W} height={H} onPointerDown={jump} aria-label="Base Rush game. Tap or press space to jump." />
      <div className="controls">
        <span>SPACE / ↑ TO JUMP</span>
        <button onClick={status === "playing" ? () => setStatus("over") : start}>
          {status === "playing" ? <><RotateCcw size={16}/> END RUN</> : <><Play size={16} fill="currentColor"/> {status === "over" ? "PLAY AGAIN" : "START GAME"}</>}
        </button>
        <span>COLLECT BLUE TOKENS</span>
      </div>
      <button className="mobile-jump" onClick={jump}><ArrowUp size={18}/> JUMP</button>
    </section>
    <footer><span>BASE RUSH <b>0.1.0</b></span><span>NO WALLET NEEDED TO PLAY</span></footer>
  </main>;
}
