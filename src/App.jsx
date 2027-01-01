import React, { useCallback, useEffect, useRef, useState } from "react";
import { BrowserProvider, Contract } from "ethers";
import {
  ArrowUp, Play, RotateCcw, Trophy, Zap, Wallet, ChevronDown,
  Clock, CheckCircle, ExternalLink, Shield, Magnet, Crosshair,
  Maximize2, Minimize2,
} from "lucide-react";

const W = 720;
const H = 420;
const PLAYER_W = 36;
const PLAYER_H = 44;
const GROUND_Y = H - 42;

const BASE_CHAIN_ID = "0x2105";
const CONTRACT_ADDRESS = "0xeA369f02039412D0178EB21f048FAadf0Df5C514";

const CONTRACT_ABI = [
  "function checkIn() external",
  "function canCheckIn(address player) external view returns (bool)",
  "function lastCheckIn(address player) external view returns (uint256)",
  "function CHECK_IN_INTERVAL() external view returns (uint256)",
];

const COIN_SCORE = 100;
const POWERUP_DURATION = 7000;
const FIRE_COOLDOWN = 260;
const PLAYER_MOVE_SPEED = 5.5;

function getWalletProviders() {
  if (typeof window === "undefined" || !window.ethereum) return [];
  const injected = window.ethereum;
  const providers = injected.providers || [injected];

  return [...new Set(providers)]
    .filter((provider) => provider.isRabby || provider.isMetaMask)
    .map((provider) => ({
      provider,
      name: provider.isRabby ? "Rabby Wallet" : "MetaMask",
    }));
}

function formatTime(seconds) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;

  return [
    String(hours).padStart(2, "0"),
    String(minutes).padStart(2, "0"),
    String(secs).padStart(2, "0"),
  ].join(":");
}

function getErrorMessage(error) {
  if (error?.code === 4001 || error?.code === "ACTION_REJECTED") {
    return "Transaction was rejected in your wallet.";
  }

  return error?.shortMessage || error?.reason || error?.message ||
    "Something went wrong.";
}

function getGameSpeed(score) {
  return Math.min(9, 4.5 + score / 650);
}

function getMaxEnemies(stage) {
  if (stage <= 1) return 1;
  if (stage === 2) return 2;
  if (stage === 3) return 3;
  return Math.min(5, 3 + Math.floor((stage - 3) / 2));
}

function getEnemySpawnDelay(stage) {
  if (stage <= 1) return 135 + Math.random() * 35;
  if (stage === 2) return 110 + Math.random() * 30;
  if (stage === 3) return 90 + Math.random() * 25;
  return Math.max(55, 85 - stage * 3) + Math.random() * 20;
}

function overlaps(a, b) {
  return (
    a.x < b.x + b.w &&
    a.x + a.w > b.x &&
    a.y < b.y + b.h &&
    a.y + a.h > b.y
  );
}

function createGame() {
  return {
    player: {
      x: 92,
      y: GROUND_Y - PLAYER_H,
      vy: 0,
      grounded: true,
      jumps: 0,
      shield: false,
      shieldUntil: 0,
      magnetUntil: 0,
    },

    obstacles: [],
    coins: [],
    powerups: [],
    bullets: [],
    enemyBullets: [],
    turrets: [],
    particles: [],

    score: 0,
    frame: 0,
    speed: 4.5,

    spawn: 65,
    coinSpawn: 45,
    powerupSpawn: 650,
    turretSpawn: 360,

    stage: 1,
    boss: null,
    nextBossScore: 1000,
    bossWarning: false,
    bossWarningTimer: 0,

    lastShot: 0,
    lastTime: 0,
    ended: false,
    finished: false,
  };
}

// ---------------- ENEMIES ----------------

function spawnObstacle(game) {
  const score = game.score;
  const types = ["mine", "bot"];

  if (score >= 500) types.push("fastbot");
  if (score >= 900) types.push("laser");
  if (score >= 1200) types.push("drone");
  if (score >= 1800) types.push("armoredDrone");
  if (score >= 2500) types.push("hunter");

  if (game.stage === 1) {
    types.splice(2);
  } else if (game.stage === 2) {
    const allowed = ["mine", "bot", "fastbot", "laser"];
    const available = types.filter((type) => allowed.includes(type));
    types.length = 0;
    types.push(...available);
  }

  const type = types[Math.floor(Math.random() * types.length)];
  const x = W + 30;

  if (type === "mine") {
    const size = 29 + Math.random() * 7;

    game.obstacles.push({
      type,
      x,
      y: GROUND_Y - size,
      w: size,
      h: size,
      rotation: 0,
      hp: Infinity,
    });
  }

  if (type === "bot" || type === "fastbot") {
    game.obstacles.push({
      type,
      x,
      y: GROUND_Y - 40,
      w: 38,
      h: 40,
      phase: Math.random() * 6,
      hp: type === "fastbot" ? 2 : 1,
      speedFactor: type === "fastbot" ? 1.4 : 1.05,
    });
  }

  if (type === "laser") {
    game.obstacles.push({
      type,
      x,
      y: GROUND_Y - 63,
      w: 76,
      h: 9,
      phase: Math.random() * 6,
      hp: Infinity,
    });
  }

  if (["drone", "armoredDrone", "hunter"].includes(type)) {
    const height = type === "hunter"
      ? 95 + Math.random() * 130
      : 125 + Math.random() * 85;

    game.obstacles.push({
      type,
      x,
      y: GROUND_Y - height,
      baseY: GROUND_Y - height,
      w: type === "armoredDrone" ? 50 : 44,
      h: 30,
      phase: Math.random() * 6,
      hp: type === "armoredDrone" ? 3 : type === "hunter" ? 2 : 1,
      speedFactor: type === "armoredDrone" ? 1.3 : 1.1,
    });
  }

  game.spawn = getEnemySpawnDelay(game.stage);
}

function getTurretStats(score) {
  if (score < 500) {
    return { hp: 4, reward: 250, fireRate: 165, bulletSpeed: 3.2 };
  }
  if (score < 1000) {
    return { hp: 7, reward: 500, fireRate: 135, bulletSpeed: 3.8 };
  }
  if (score < 1600) {
    return { hp: 12, reward: 750, fireRate: 100, bulletSpeed: 4.5 };
  }
  return { hp: 16, reward: 1000, fireRate: 75, bulletSpeed: 5.2 };
}

function spawnTurret(game) {
  const active = game.turrets.filter((turret) => !turret.dead);
  const maxTurrets = game.score < 800 ? 1 : game.score < 1800 ? 2 : 3;

  if (active.length >= maxTurrets || game.boss) return;

  const stats = getTurretStats(game.score);
  const targetX = W - 135 - active.length * 72;
  const y = GROUND_Y - 95 - Math.random() * 130;

  game.turrets.push({
    x: W + 70,
    targetX,
    y,
    w: 58,
    h: 62,
    hp: stats.hp,
    maxHp: stats.hp,
    reward: stats.reward,
    fireRate: stats.fireRate,
    fireTimer: 55 + Math.random() * 45,
    bulletSpeed: stats.bulletSpeed * 2,
    dead: false,
    phase: Math.random() * 6,
  });
}

// ---------------- BOSS SYSTEM ----------------

function spawnBoss(game) {
  const stage = game.stage;

  // Boss health reduced by 50%.
  // Stage 1: 15 | Stage 2: 23 | Stage 3: 30 | Stage 4: 38
  const hp = Math.ceil((30 + (stage - 1) * 15) / 2);

  game.boss = {
    x: W + 120,
    targetX: W - 165,
    y: 100,
    baseY: 100,
    w: 110,
    h: 115,
    hp,
    maxHp: hp,
    stage,
    reward: 1000 + stage * 500,
    fireTimer: 100,

    // Longer delay between boss volleys.
    fireRate: Math.max(90, 165 - stage * 8),

    bulletSpeed: (4.5 + stage * 0.6) * 2 * 0.7,
    phase: 0,
    dead: false,
    attackMode: 0,
  };

  game.turrets.forEach((turret) => {
    turret.dead = true;
  });
  game.turrets = [];
  game.bossWarning = true;
  game.bossWarningTimer = 150;
}

function spawnCoin(game) {
  game.coins.push({
    x: W + 20,
    y: GROUND_Y - 95 - Math.random() * 160,
    r: 11,
    spin: Math.random() * 6,
    taken: false,
  });
}

function spawnPowerUp(game) {
  const type = Math.random() < 0.5 ? "shield" : "magnet";

  game.powerups.push({
    type,
    x: W + 20,
    y: GROUND_Y - 110 - Math.random() * 110,
    r: 15,
    phase: Math.random() * 6,
    taken: false,
  });

  game.powerupSpawn = 650 + Math.random() * 400;
}

// ---------------- DRAWING ----------------

function drawBackground(ctx) {
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#0b2450");
  bg.addColorStop(1, "#071126");

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = "rgba(80,150,255,.10)";
  ctx.lineWidth = 1;

  for (let x = 0; x < W; x += 36) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }

  for (let y = 30; y < H; y += 36) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  ctx.fillStyle = "#132b50";
  ctx.fillRect(0, H - 40, W, 40);

  ctx.fillStyle = "#2d83ff";
  ctx.shadowBlur = 12;
  ctx.shadowColor = "#2d83ff";
  ctx.fillRect(0, H - 42, W, 2);
  ctx.shadowBlur = 0;
}

function drawPlayer(ctx, player, now) {
  const x = player.x;
  const y = player.y;
  const cx = x + PLAYER_W / 2;

  ctx.save();

  if (player.shield && now < player.shieldUntil) {
    ctx.beginPath();
    ctx.arc(cx, y + 22, 34, 0, Math.PI * 2);
    ctx.strokeStyle = "#42e8ff";
    ctx.lineWidth = 3;
    ctx.shadowBlur = 22;
    ctx.shadowColor = "#42e8ff";
    ctx.stroke();
  }

  ctx.strokeStyle = "#6bdcff";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx, y + 5);
  ctx.lineTo(cx, y - 4);
  ctx.stroke();

  ctx.fillStyle = "#fff";
  ctx.shadowBlur = 12;
  ctx.shadowColor = "#42e8ff";
  ctx.beginPath();
  ctx.arc(cx, y - 6, 3, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#1689e8";
  ctx.strokeStyle = "#75dcff";
  ctx.lineWidth = 2;
  ctx.shadowBlur = 18;
  ctx.shadowColor = "#1689e8";

  ctx.beginPath();
  ctx.roundRect(x + 3, y + 2, 30, 20, 6);
  ctx.fill();
  ctx.stroke();

  ctx.shadowBlur = 10;
  ctx.shadowColor = "#fff";
  ctx.fillStyle = "#fff";
  ctx.fillRect(x + 9, y + 10, 5, 4);
  ctx.fillRect(x + 22, y + 10, 5, 4);

  ctx.shadowBlur = 12;
  ctx.shadowColor = "#1689e8";
  ctx.fillStyle = "#123e70";
  ctx.strokeStyle = "#48bfff";

  ctx.beginPath();
  ctx.roundRect(x + 5, y + 24, 26, 16, 5);
  ctx.fill();
  ctx.stroke();

  ctx.shadowBlur = 0;
  ctx.fillStyle = "#fff";
  ctx.fillRect(x + 12, y + 29, 13, 3);
  ctx.fillRect(x + 12, y + 34, 13, 3);

  ctx.fillStyle = "#55c8ff";
  ctx.fillRect(x + 8, y + 40, 8, 3);
  ctx.fillRect(x + 21, y + 40, 8, 3);

  ctx.restore();
}

function drawMine(ctx, o) {
  const cx = o.x + o.w / 2;
  const cy = o.y + o.h / 2;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(o.rotation);

  ctx.shadowBlur = 17;
  ctx.shadowColor = "#ff315d";
  ctx.fillStyle = "#e82e57";
  ctx.strokeStyle = "#ff9caf";
  ctx.lineWidth = 2;

  ctx.beginPath();

  for (let i = 0; i < 16; i++) {
    const angle = (Math.PI * 2 * i) / 16;
    const radius = i % 2 === 0 ? o.w * 0.53 : o.w * 0.36;
    const px = Math.cos(angle) * radius;
    const py = Math.sin(angle) * radius;

    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }

  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.shadowBlur = 0;
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(0, 0, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawBot(ctx, o) {
  const fast = o.type === "fastbot";
  const bob = Math.sin(o.phase) * 2;

  ctx.save();
  ctx.shadowBlur = 16;
  ctx.shadowColor = fast ? "#c45aff" : "#ff315d";

  ctx.fillStyle = fast ? "#7622a9" : "#a51f49";
  ctx.strokeStyle = fast ? "#e1a3ff" : "#ff7195";
  ctx.lineWidth = 2;

  ctx.beginPath();
  ctx.roundRect(o.x, o.y + bob, o.w, o.h, 7);
  ctx.fill();
  ctx.stroke();

  ctx.shadowBlur = 0;
  ctx.fillStyle = "#ffb5c7";
  ctx.fillRect(o.x + 7, o.y + 11 + bob, 6, 5);
  ctx.fillRect(o.x + 24, o.y + 11 + bob, 6, 5);

  ctx.fillStyle = "#57162d";
  ctx.fillRect(o.x + 10, o.y + 28 + bob, 18, 3);

  if (o.hp > 1) {
    ctx.fillStyle = "#fff";
    ctx.font = "bold 10px Arial";
    ctx.fillText(String(o.hp), o.x + 14, o.y - 5);
  }

  ctx.restore();
}

function drawLaser(ctx, o) {
  const pulse = 0.65 + Math.sin(o.phase) * 0.25;

  ctx.save();
  ctx.fillStyle = "#7134b9";
  ctx.shadowBlur = 12;
  ctx.shadowColor = "#a64cff";

  ctx.fillRect(o.x + 3, o.y - 17, 7, 62);
  ctx.fillRect(o.x + o.w - 10, o.y - 17, 7, 62);

  ctx.globalAlpha = pulse;
  ctx.fillStyle = "#ff315d";
  ctx.shadowBlur = 22;
  ctx.shadowColor = "#ff315d";
  ctx.fillRect(o.x, o.y, o.w, o.h);

  ctx.fillStyle = "#ffd8e1";
  ctx.fillRect(o.x, o.y + 3, o.w, 3);
  ctx.restore();
}

function drawDrone(ctx, o) {
  const bob = Math.sin(o.phase) * 7;
  const armored = o.type === "armoredDrone";
  const hunter = o.type === "hunter";

  ctx.save();
  ctx.translate(o.x, o.y + bob);

  ctx.shadowBlur = 18;
  ctx.shadowColor = hunter ? "#ff315d" : armored ? "#ff9c52" : "#bd55ff";

  ctx.fillStyle = hunter ? "#9f2445" : armored ? "#9b3b20" : "#6331a5";
  ctx.strokeStyle = hunter ? "#ff8aa5" : armored ? "#ffb36b" : "#d39aff";
  ctx.lineWidth = 2;

  ctx.beginPath();
  ctx.roundRect(0, 4, o.w, o.h - 7, 9);
  ctx.fill();
  ctx.stroke();

  ctx.shadowBlur = 0;
  ctx.fillStyle = "#a85cff";
  ctx.fillRect(-8, 8, 10, 5);
  ctx.fillRect(o.w - 2, 8, 10, 5);

  ctx.fillStyle = "#ff426f";
  ctx.shadowBlur = 12;
  ctx.shadowColor = "#ff426f";
  ctx.beginPath();
  ctx.arc(o.w / 2, 15, 5, 0, Math.PI * 2);
  ctx.fill();

  if (o.hp > 1) {
    ctx.fillStyle = "#fff";
    ctx.font = "bold 10px Arial";
    ctx.fillText(String(o.hp), o.w / 2 - 3, -2);
  }

  ctx.restore();
}

function drawTurret(ctx, turret) {
  if (turret.dead) return;

  const x = turret.x;
  const y = turret.y;
  const bob = Math.sin(turret.phase) * 2;
  const hp = Math.max(0, turret.hp / turret.maxHp);

  ctx.save();

  ctx.fillStyle = "#342c38";
  ctx.strokeStyle = "#8b7788";
  ctx.lineWidth = 2;
  ctx.fillRect(x + 10, y + 48 + bob, 14, 14);
  ctx.strokeRect(x + 10, y + 48 + bob, 14, 14);
  ctx.fillRect(x + 35, y + 48 + bob, 14, 14);
  ctx.strokeRect(x + 35, y + 48 + bob, 14, 14);

  ctx.fillStyle = "#63515d";
  ctx.fillRect(x + 5, y + 58 + bob, 22, 5);
  ctx.fillRect(x + 32, y + 58 + bob, 22, 5);

  ctx.shadowBlur = 18;
  ctx.shadowColor = "#ff315d";
  ctx.fillStyle = "#493541";
  ctx.strokeStyle = "#a77a89";
  ctx.lineWidth = 3;

  ctx.beginPath();
  ctx.roundRect(x + 5, y + 19 + bob, 48, 34, 5);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#75606b";
  ctx.fillRect(x, y + 22 + bob, 13, 19);
  ctx.fillRect(x + 45, y + 22 + bob, 13, 19);

  ctx.fillStyle = "#65515b";
  ctx.strokeStyle = "#c18a9a";
  ctx.beginPath();
  ctx.roundRect(x + 10, y + 1 + bob, 39, 25, 5);
  ctx.fill();
  ctx.stroke();

  ctx.shadowBlur = 13;
  ctx.shadowColor = "#ff174f";
  ctx.fillStyle = "#ff174f";
  ctx.fillRect(x + 16, y + 10 + bob, 9, 5);
  ctx.fillRect(x + 34, y + 10 + bob, 9, 5);

  ctx.shadowBlur = 0;
  ctx.fillStyle = "#1c1118";
  ctx.fillRect(x + 22, y + 19 + bob, 16, 3);

  ctx.fillStyle = "#c0a3ae";
  ctx.fillRect(x - 15, y + 31 + bob, 26, 10);
  ctx.fillStyle = "#ff315d";
  ctx.fillRect(x - 17, y + 33 + bob, 5, 6);

  ctx.shadowBlur = 12;
  ctx.shadowColor = "#ff315d";
  ctx.fillStyle = "#ff315d";
  ctx.beginPath();
  ctx.arc(x + 29, y + 39 + bob, 5, 0, Math.PI * 2);
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.fillStyle = "#080d19";
  ctx.fillRect(x + 2, y - 13, 54, 6);
  ctx.fillStyle = hp > 0.5 ? "#42e8ff" : hp > 0.25 ? "#ffbd4a" : "#ff315d";
  ctx.fillRect(x + 2, y - 13, 54 * hp, 6);

  ctx.fillStyle = "#fff";
  ctx.font = "bold 9px Arial";
  ctx.textAlign = "center";
  ctx.fillText(`${turret.hp}/${turret.maxHp}`, x + 29, y - 17);

  ctx.restore();
}

function drawBoss(ctx, boss) {
  if (!boss || boss.dead) return;

  const x = boss.x;
  const y = boss.y;
  const hp = Math.max(0, boss.hp / boss.maxHp);
  const pulse = Math.sin(boss.phase * 0.12) * 3;

  ctx.save();

  ctx.fillStyle = "#30202b";
  ctx.strokeStyle = "#ff758f";
  ctx.lineWidth = 3;
  ctx.fillRect(x + 25, y + 94, 23, 20);
  ctx.strokeRect(x + 25, y + 94, 23, 20);
  ctx.fillRect(x + 66, y + 94, 23, 20);
  ctx.strokeRect(x + 66, y + 94, 23, 20);

  ctx.shadowBlur = 25;
  ctx.shadowColor = "#ff174f";
  ctx.fillStyle = "#34202b";
  ctx.strokeStyle = "#ff426f";
  ctx.lineWidth = 3;

  ctx.beginPath();
  ctx.roundRect(x + 13, y + 24, 84, 78, 12);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#59404a";
  ctx.strokeStyle = "#ff758f";

  ctx.beginPath();
  ctx.roundRect(x + 20, y, 65, 43, 8);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#8b5260";
  ctx.beginPath();
  ctx.moveTo(x + 25, y + 8);
  ctx.lineTo(x + 8, y - 10);
  ctx.lineTo(x + 35, y + 10);
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(x + 80, y + 8);
  ctx.lineTo(x + 98, y - 10);
  ctx.lineTo(x + 72, y + 10);
  ctx.fill();

  ctx.fillStyle = "#ff174f";
  ctx.shadowBlur = 18;
  ctx.shadowColor = "#ff174f";
  ctx.fillRect(x + 31, y + 16, 15, 7);
  ctx.fillRect(x + 59, y + 16, 15, 7);

  ctx.shadowBlur = 0;
  ctx.fillStyle = "#160c12";
  ctx.fillRect(x + 39, y + 31, 29, 5);

  ctx.fillStyle = "#ff315d";
  ctx.shadowBlur = 18;
  ctx.shadowColor = "#ff315d";
  ctx.beginPath();
  ctx.arc(x + 53, y + 64, 13 + pulse, 0, Math.PI * 2);
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.fillStyle = "#65414c";
  ctx.strokeStyle = "#ff758f";
  ctx.fillRect(x, y + 40, 18, 42);
  ctx.strokeRect(x, y + 40, 18, 42);
  ctx.fillRect(x + 92, y + 40, 18, 42);
  ctx.strokeRect(x + 92, y + 40, 18, 42);

  ctx.fillStyle = "#ff315d";
  ctx.fillRect(x - 15, y + 53, 27, 13);

  ctx.shadowBlur = 0;
  ctx.fillStyle = "#080d19";
  ctx.fillRect(x + 10, y - 27, 90, 9);

  ctx.fillStyle = hp > 0.5 ? "#42e8ff" : hp > 0.25 ? "#ffbd4a" : "#ff315d";
  ctx.fillRect(x + 10, y - 27, 90 * hp, 9);

  ctx.textAlign = "center";
  ctx.font = "bold 12px system-ui";
  ctx.fillStyle = "#fff";
  ctx.fillText(`BOSS · STAGE ${boss.stage}`, x + 55, y - 34);

  ctx.restore();
}

function drawCoin(ctx, coin) {
  if (coin.taken) return;

  ctx.save();
  ctx.translate(coin.x, coin.y);
  ctx.rotate(Math.sin(coin.spin) * 0.25);

  ctx.shadowBlur = 20;
  ctx.shadowColor = "#4b9dff";
  ctx.fillStyle = "#2f86ff";

  ctx.beginPath();
  ctx.arc(0, 0, coin.r, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "#b9dcff";
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = "#fff";
  ctx.font = "bold 13px Arial";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("B", 0, 1);
  ctx.restore();
}

function drawPowerUp(ctx, powerup) {
  if (powerup.taken) return;

  const bob = Math.sin(powerup.phase) * 4;
  const color = powerup.type === "shield" ? "#42e8ff" : "#b66cff";

  ctx.save();
  ctx.translate(powerup.x, powerup.y + bob);

  ctx.shadowBlur = 20;
  ctx.shadowColor = color;
  ctx.fillStyle = "#10294b";
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;

  ctx.beginPath();
  ctx.arc(0, 0, powerup.r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.shadowBlur = 0;
  ctx.fillStyle = color;
  ctx.font = "bold 15px Arial";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(powerup.type === "shield" ? "S" : "M", 0, 1);
  ctx.restore();
}

function drawBullet(ctx, bullet) {
  ctx.save();
  ctx.fillStyle = "#54eaff";
  ctx.shadowBlur = 18;
  ctx.shadowColor = "#54eaff";
  ctx.fillRect(bullet.x, bullet.y, bullet.w, bullet.h);
  ctx.restore();
}

function drawEnemyBullet(ctx, bullet) {
  ctx.save();

  ctx.fillStyle = "#ff315d";
  ctx.shadowBlur = 18;
  ctx.shadowColor = "#ff315d";

  ctx.beginPath();
  ctx.arc(
    bullet.x + bullet.w / 2,
    bullet.y + bullet.h / 2,
    bullet.w / 2,
    0,
    Math.PI * 2
  );
  ctx.fill();

  ctx.restore();
}

function drawParticles(ctx, particles) {
  particles.forEach((particle) => {
    ctx.save();
    ctx.globalAlpha = Math.max(0, particle.life / 35);
    ctx.fillStyle = "#ff9caf";
    ctx.shadowBlur = 12;
    ctx.shadowColor = "#ff315d";
    ctx.fillRect(particle.x, particle.y, 4, 4);
    ctx.restore();
  });
}

// ---------------- MAIN APP ----------------

export default function App() {
  const canvasRef = useRef(null);
  const gameRef = useRef(null);
  const startingRef = useRef(false);

  const keysRef = useRef({
    forward: false,
    backward: false,
  });

  const gameShellRef = useRef(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [status, setStatus] = useState("ready");
  const [score, setScore] = useState(0);

  const [best, setBest] = useState(() => {
    try {
      return Number(localStorage.getItem("base-rush-best") || 0);
    } catch {
      return 0;
    }
  });

  const [wallet, setWallet] = useState("");
  const [walletProvider, setWalletProvider] = useState(null);
  const [walletName, setWalletName] = useState("");
  const [walletError, setWalletError] = useState("");
  const [walletMenu, setWalletMenu] = useState(false);
  const [providers, setProviders] = useState([]);

  const [checkInInfo, setCheckInInfo] = useState(null);
  const [starting, setStarting] = useState(false);
  const [pendingTx, setPendingTx] = useState("");
  const [checkInMessage, setCheckInMessage] = useState("");
  const [now, setNow] = useState(Date.now());

  const [leaderboard, setLeaderboard] = useState([]);
  const [leaderboardOpen, setLeaderboardOpen] = useState(false);
  const [leaderboardLoading, setLeaderboardLoading] = useState(false);
  const [leaderboardError, setLeaderboardError] = useState("");

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(
        document.fullscreenElement === gameShellRef.current
      );
    };

    document.addEventListener("fullscreenchange", onFullscreenChange);

    return () => {
      document.removeEventListener("fullscreenchange", onFullscreenChange);
    };
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const element = gameShellRef.current;

    if (!element) return;

    try {
      if (document.fullscreenElement === element) {
        await document.exitFullscreen();
      } else {
        await element.requestFullscreen();
      }
    } catch (error) {
      console.error("Fullscreen error:", error);
    }
  }, []);

  useEffect(() => {
    const detect = () => setProviders(getWalletProviders());

    detect();
    window.addEventListener("ethereum#initialized", detect);

    return () => {
      window.removeEventListener("ethereum#initialized", detect);
    };
  }, []);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const refreshCheckInStatus = useCallback(
    async (account = wallet, selectedProvider = walletProvider) => {
      if (!account || !selectedProvider) {
        setCheckInInfo(null);
        return;
      }

      try {
        const chainId = await selectedProvider.request({
          method: "eth_chainId",
        });

        if (chainId !== BASE_CHAIN_ID) {
          setCheckInInfo(null);
          setWalletError("Please switch to Base Mainnet.");
          return;
        }

        const browserProvider = new BrowserProvider(selectedProvider);
        const contract = new Contract(
          CONTRACT_ADDRESS,
          CONTRACT_ABI,
          browserProvider
        );

        const [allowed, last, interval] = await Promise.all([
          contract.canCheckIn(account),
          contract.lastCheckIn(account),
          contract.CHECK_IN_INTERVAL(),
        ]);

        const lastTimestamp = Number(last);
        const intervalSeconds = Number(interval);

        setCheckInInfo({
          canCheckIn: Boolean(allowed),
          lastCheckIn: lastTimestamp,
          nextCheckInAt: lastTimestamp > 0
            ? (lastTimestamp + intervalSeconds) * 1000
            : 0,
        });

        setWalletError("");
      } catch (error) {
        console.error(error);
        setCheckInInfo(null);
        setWalletError("Could not read the Base Rush contract.");
      }
    },
    [wallet, walletProvider]
  );

  useEffect(() => {
    if (!walletProvider) return;

    const onAccountsChanged = (accounts) => {
      const account = accounts?.[0] || "";

      setWallet(account);
      setCheckInInfo(null);
      setCheckInMessage("");
      setPendingTx("");

      if (!account) {
        setWalletProvider(null);
        setWalletName("");
      }
    };

    const onChainChanged = (chainId) => {
      setCheckInInfo(null);
      setWalletError(
        chainId !== BASE_CHAIN_ID ? "Please switch to Base Mainnet." : ""
      );
    };

    walletProvider.on?.("accountsChanged", onAccountsChanged);
    walletProvider.on?.("chainChanged", onChainChanged);

    return () => {
      walletProvider.removeListener?.("accountsChanged", onAccountsChanged);
      walletProvider.removeListener?.("chainChanged", onChainChanged);
    };
  }, [walletProvider]);

  useEffect(() => {
    if (wallet && walletProvider) {
      refreshCheckInStatus(wallet, walletProvider);
    } else {
      setCheckInInfo(null);
    }
  }, [wallet, walletProvider, refreshCheckInStatus]);

  const connectWallet = async (selected) => {
    try {
      setWalletError("");
      setWalletMenu(false);

      const accounts = await selected.provider.request({
        method: "eth_requestAccounts",
      });

      if (!accounts?.length) {
        throw new Error("No wallet account was selected.");
      }

      let chainId = await selected.provider.request({
        method: "eth_chainId",
      });

      if (chainId !== BASE_CHAIN_ID) {
        try {
          await selected.provider.request({
            method: "wallet_switchEthereumChain",
            params: [{ chainId: BASE_CHAIN_ID }],
          });
        } catch (switchError) {
          if (switchError.code === 4902) {
            await selected.provider.request({
              method: "wallet_addEthereumChain",
              params: [{
                chainId: BASE_CHAIN_ID,
                chainName: "Base",
                nativeCurrency: {
                  name: "Ether",
                  symbol: "ETH",
                  decimals: 18,
                },
                rpcUrls: ["https://mainnet.base.org"],
                blockExplorerUrls: ["https://basescan.org"],
              }],
            });
          } else {
            throw switchError;
          }
        }

        chainId = await selected.provider.request({
          method: "eth_chainId",
        });
      }

      if (chainId !== BASE_CHAIN_ID) {
        throw new Error("Please connect to Base Mainnet.");
      }

      setWalletProvider(selected.provider);
      setWalletName(selected.name);
      setWallet(accounts[0]);
    } catch (error) {
      setWalletError(getErrorMessage(error));
    }
  };

  const disconnectWallet = () => {
    setWallet("");
    setWalletProvider(null);
    setWalletName("");
    setWalletError("");
    setWalletMenu(false);
    setCheckInInfo(null);
    setCheckInMessage("");
    setPendingTx("");
  };

  const loadLeaderboard = useCallback(async () => {
    setLeaderboardLoading(true);
    setLeaderboardError("");

    try {
      const response = await fetch("/api/leaderboard");
      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || "Could not load leaderboard.");
      }

      setLeaderboard(data.leaderboard || []);
    } catch (error) {
      setLeaderboardError(error.message || "Could not load leaderboard.");
    } finally {
      setLeaderboardLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLeaderboard();
  }, [loadLeaderboard]);

  const finishRun = useCallback(async () => {
    const game = gameRef.current;

    if (!game || game.finished) return;

    game.finished = true;
    game.ended = true;

    const finalScore = Math.floor(game.score);

    setScore(finalScore);
    setStatus("over");

    keysRef.current.forward = false;
    keysRef.current.backward = false;

    setBest((old) => {
      const next = Math.max(old, finalScore);

      try {
        localStorage.setItem("base-rush-best", String(next));
      } catch {
        // Storage unavailable.
      }

      return next;
    });

    if (!wallet) return;

    try {
      const response = await fetch("/api/leaderboard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ wallet, score: finalScore }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || "Score submission failed.");
      }

      await loadLeaderboard();
    } catch (error) {
      setLeaderboardError(error.message || "Score submission failed.");
    }
  }, [wallet, loadLeaderboard]);

  const startGame = useCallback(() => {
    keysRef.current.forward = false;
    keysRef.current.backward = false;

    gameRef.current = createGame();
    setScore(0);
    setStatus("playing");
  }, []);

  const handleStart = useCallback(async () => {
    if (status === "playing" || startingRef.current) return;

    if (!wallet || !walletProvider) {
      setWalletError("Connect your wallet to start playing.");
      setWalletMenu(true);
      return;
    }

    startingRef.current = true;
    setStarting(true);
    setWalletError("");
    setCheckInMessage("");
    setPendingTx("");

    try {
      const chainId = await walletProvider.request({
        method: "eth_chainId",
      });

      if (chainId !== BASE_CHAIN_ID) {
        throw new Error("Please switch to Base Mainnet first.");
      }

      const browserProvider = new BrowserProvider(walletProvider);
      const signer = await browserProvider.getSigner();

      const contract = new Contract(
        CONTRACT_ADDRESS,
        CONTRACT_ABI,
        signer
      );

      const allowed = await contract.canCheckIn(wallet);

      if (allowed) {
        setCheckInMessage("Waiting for your daily check-in...");

        const tx = await contract.checkIn();

        setPendingTx(tx.hash);
        setCheckInMessage(
          "Transaction submitted. Waiting for confirmation..."
        );

        const receipt = await tx.wait();

        if (!receipt || receipt.status !== 1) {
          throw new Error("Check-in transaction failed.");
        }

        setCheckInMessage("Daily check-in confirmed on Base!");
        await refreshCheckInStatus(wallet, walletProvider);
      } else {
        setCheckInMessage(
          "Daily check-in already active. Starting game..."
        );
        await refreshCheckInStatus(wallet, walletProvider);
      }

      startGame();
    } catch (error) {
      console.error(error);
      setWalletError(getErrorMessage(error));
      setCheckInMessage("Game not started. Check-in was not completed.");
    } finally {
      startingRef.current = false;
      setStarting(false);
    }
  }, [
    status,
    wallet,
    walletProvider,
    refreshCheckInStatus,
    startGame,
  ]);

  const jump = useCallback(() => {
    if (status === "ready" || status === "over") {
      handleStart();
      return;
    }

    const game = gameRef.current;
    if (!game || game.ended || status !== "playing") return;

    if (game.player.jumps < 2) {
      game.player.vy = game.player.jumps === 0 ? -12.5 : -11.5;
      game.player.grounded = false;
      game.player.jumps += 1;
    }
  }, [status, handleStart]);

  const shoot = useCallback((event) => {
    if (event) event.preventDefault();

    const game = gameRef.current;
    if (!game || game.ended || status !== "playing") return;

    const currentTime = performance.now();
    if (currentTime - game.lastShot < FIRE_COOLDOWN) return;

    game.lastShot = currentTime;

    game.bullets.push({
      x: game.player.x + PLAYER_W,
      y: game.player.y + 21,
      w: 18,
      h: 5,
      speed: 12,
      hit: false,
    });
  }, [status]);

  // D = move right/forward. A = move left/backward.
  // Space/W/Up = jump. F/Enter = shoot.
  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.code === "KeyD") {
        event.preventDefault();
        keysRef.current.forward = true;
      }

      if (event.code === "KeyA") {
        event.preventDefault();
        keysRef.current.backward = true;
      }

      if (["Space", "ArrowUp", "KeyW"].includes(event.code)) {
        event.preventDefault();
        if (!event.repeat) jump();
      }

      if (event.code === "KeyF" || event.code === "Enter") {
        event.preventDefault();
        if (!event.repeat) shoot(event);
      }
    };

    const onKeyUp = (event) => {
      if (event.code === "KeyD") {
        keysRef.current.forward = false;
      }

      if (event.code === "KeyA") {
        keysRef.current.backward = false;
      }
    };

    const onWindowBlur = () => {
      keysRef.current.forward = false;
      keysRef.current.backward = false;
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onWindowBlur);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onWindowBlur);
    };
  }, [jump, shoot]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const preventMenu = (event) => event.preventDefault();
    canvas.addEventListener("contextmenu", preventMenu);

    return () => canvas.removeEventListener("contextmenu", preventMenu);
  }, []);

  // ---------------- GAME ENGINE ----------------

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    let raf;

    const drawOverlay = () => {
      ctx.fillStyle = "rgba(3,10,25,.58)";
      ctx.fillRect(0, 0, W, H);

      ctx.textAlign = "center";
      ctx.fillStyle = "#fff";
      ctx.font = "800 34px system-ui";
      ctx.fillText(
        status === "over" ? "RUN OVER" : "READY TO RUSH?",
        W / 2,
        170
      );

      ctx.fillStyle = "#a9c8f5";
      ctx.font = "16px system-ui";
      ctx.fillText(
        status === "over"
          ? "Collect Base tokens. Defeat the bosses."
          : "Jump, shoot and defeat the machines.",
        W / 2,
        204
      );
    };

    const draw = (timestamp) => {
      const game = gameRef.current;

      drawBackground(ctx);

      if (game && status === "playing" && !game.ended) {
        const delta = game.lastTime
          ? Math.min((timestamp - game.lastTime) / 16.67, 2)
          : 1;

        game.lastTime = timestamp;
        game.frame++;

        game.speed = getGameSpeed(game.score);

        const speed = game.speed * delta;
        const player = game.player;

        // Player horizontal movement.
        // D moves right; A moves left.
        if (keysRef.current.forward) {
          player.x += PLAYER_MOVE_SPEED * delta;
        }

        if (keysRef.current.backward) {
          player.x -= PLAYER_MOVE_SPEED * delta;
        }

        player.x = Math.max(
          0,
          Math.min(W - PLAYER_W, player.x)
        );

        // Player physics.
        player.vy += 0.62 * delta;
        player.y += player.vy * delta;

        if (player.y >= GROUND_Y - PLAYER_H) {
          player.y = GROUND_Y - PLAYER_H;
          player.vy = 0;
          player.grounded = true;
          player.jumps = 0;
        }

        if (timestamp >= player.shieldUntil) {
          player.shield = false;
        }

        // Spawn obstacles with a shared enemy/turret limit.
        game.spawn -= delta;

        const activeObstacles = game.obstacles.filter(
          (enemy) => enemy.x + enemy.w > 0 && enemy.w > 0
        ).length;

        const activeTurrets = game.turrets.filter(
          (turret) => !turret.dead
        ).length;

        const maxEnemies = getMaxEnemies(game.stage);

        if (
          game.spawn <= 0 &&
          activeObstacles + activeTurrets < maxEnemies &&
          !game.boss
        ) {
          spawnObstacle(game);
        }

        game.coinSpawn -= delta;

        if (game.coinSpawn <= 0) {
          spawnCoin(game);
          game.coinSpawn = 40 + Math.random() * 45;
        }

        game.powerupSpawn -= delta;

        if (game.powerupSpawn <= 0) {
          spawnPowerUp(game);
        }

        // Turrets stop spawning while boss is active.
        game.turretSpawn -= delta;

        const currentEnemies =
          game.obstacles.filter(
            (enemy) => enemy.x + enemy.w > 0 && enemy.w > 0
          ).length +
          game.turrets.filter((turret) => !turret.dead).length;

        if (
          game.turretSpawn <= 0 &&
          !game.boss &&
          currentEnemies < getMaxEnemies(game.stage)
        ) {
          spawnTurret(game);

          if (game.stage === 1) {
            game.turretSpawn = 750 + Math.random() * 200;
          } else if (game.stage === 2) {
            game.turretSpawn = 600 + Math.random() * 150;
          } else {
            game.turretSpawn = 460 + Math.random() * 120;
          }
        }

        // Existing enemies movement.
        game.obstacles.forEach((o) => {
          o.x -= speed * (o.speedFactor || 1);

          if (o.type === "mine") {
            o.rotation += 0.055 * delta;
          }

          if (["drone", "armoredDrone", "hunter"].includes(o.type)) {
            o.phase += 0.055 * delta;
            o.y = o.baseY + Math.sin(o.phase) * 9;
          }

          if (["bot", "fastbot", "laser"].includes(o.type)) {
            o.phase += 0.07 * delta;
          }
        });

        game.coins.forEach((coin) => {
          coin.x -= speed;
          coin.spin += 0.12 * delta;
        });

        game.powerups.forEach((powerup) => {
          powerup.x -= speed;
          powerup.phase += 0.07 * delta;
        });

        // Turret movement and shooting.
        game.turrets.forEach((turret) => {
          if (turret.dead) return;

          turret.phase += 0.06 * delta;

          if (turret.x > turret.targetX) {
            turret.x -= Math.min(
              turret.x - turret.targetX,
              2.8 * delta
            );
          }

          turret.fireTimer -= delta;

          if (turret.fireTimer <= 0 && turret.x <= turret.targetX + 2) {
            const startX = turret.x - 12;
            const startY = turret.y + turret.h / 2;

            const targetX = player.x + PLAYER_W / 2;
            const targetY = player.y + PLAYER_H / 2;

            const dx = targetX - startX;
            const dy = targetY - startY;
            const length = Math.max(1, Math.hypot(dx, dy));

            game.enemyBullets.push({
              x: startX,
              y: startY,
              w: 12,
              h: 12,
              vx: (dx / length) * turret.bulletSpeed,
              vy: (dy / length) * turret.bulletSpeed,
              hit: false,
            });

            turret.fireTimer = turret.fireRate;
          }
        });

        // Boss appearance when score threshold is reached.
        if (!game.boss && game.score >= game.nextBossScore) {
          spawnBoss(game);
        }

        // Boss movement and attack.
        if (game.boss && !game.boss.dead) {
          const boss = game.boss;

          boss.phase += delta;

          if (boss.x > boss.targetX) {
            boss.x -= Math.min(
              boss.x - boss.targetX,
              2.2 * delta
            );
          }

          boss.y = boss.baseY + Math.sin(boss.phase * 0.035) * 35;
          boss.fireTimer -= delta;

          if (boss.fireTimer <= 0 && boss.x <= boss.targetX + 2) {
            const centerY = boss.y + boss.h / 2;

            [-0.28, 0, 0.28].forEach((angle) => {
              game.enemyBullets.push({
                x: boss.x,
                y: centerY,
                w: 13,
                h: 13,
                vx: -boss.bulletSpeed,
                vy: angle * boss.bulletSpeed,
                hit: false,
              });
            });

            boss.fireTimer = boss.fireRate;
          }
        }

        // Move player bullets.
        game.bullets.forEach((bullet) => {
          bullet.x += bullet.speed * delta;
        });

        // Move enemy bullets.
        game.enemyBullets.forEach((bullet) => {
          bullet.x += bullet.vx * delta;
          bullet.y += bullet.vy * delta;
        });

        // Player bullets destroy enemy bullets.
        for (const bullet of game.bullets) {
          if (bullet.hit) continue;

          for (const enemyBullet of game.enemyBullets) {
            if (enemyBullet.hit) continue;

            if (overlaps(
              { x: bullet.x, y: bullet.y, w: bullet.w, h: bullet.h },
              {
                x: enemyBullet.x,
                y: enemyBullet.y,
                w: enemyBullet.w,
                h: enemyBullet.h,
              }
            )) {
              bullet.hit = true;
              enemyBullet.hit = true;

              for (let i = 0; i < 5; i++) {
                game.particles.push({
                  x: enemyBullet.x,
                  y: enemyBullet.y,
                  vx: (Math.random() - 0.5) * 5,
                  vy: (Math.random() - 0.5) * 5,
                  life: 20,
                });
              }

              break;
            }
          }
        }

        // Player bullets hit moving enemies.
        for (const bullet of game.bullets) {
          if (bullet.hit) continue;

          for (const enemy of game.obstacles) {
            if (!["bot", "fastbot", "drone", "armoredDrone", "hunter"].includes(enemy.type)) {
              continue;
            }

            if (enemy.x < 0 || enemy.w <= 0) continue;

            if (overlaps(
              { x: bullet.x, y: bullet.y, w: bullet.w, h: bullet.h },
              {
                x: enemy.x + 3,
                y: enemy.y + 3,
                w: enemy.w - 6,
                h: enemy.h - 6,
              }
            )) {
              bullet.hit = true;
              enemy.hp -= 1;

              if (enemy.hp <= 0) {
                enemy.x = -100;
                enemy.w = 0;
              }

              break;
            }
          }
        }

        // Player bullets hit robot turrets.
        for (const bullet of game.bullets) {
          if (bullet.hit) continue;

          for (const turret of game.turrets) {
            if (turret.dead) continue;

            if (overlaps(
              { x: bullet.x, y: bullet.y, w: bullet.w, h: bullet.h },
              { x: turret.x - 15, y: turret.y, w: turret.w + 15, h: turret.h }
            )) {
              bullet.hit = true;
              turret.hp -= 1;

              if (turret.hp <= 0) {
                turret.dead = true;
                game.score += turret.reward;

                for (let i = 0; i < 16; i++) {
                  game.particles.push({
                    x: turret.x + turret.w / 2,
                    y: turret.y + turret.h / 2,
                    vx: (Math.random() - 0.5) * 7,
                    vy: (Math.random() - 0.5) * 7,
                    life: 35,
                  });
                }
              }

              break;
            }
          }
        }

        // Player bullets hit boss.
        if (game.boss && !game.boss.dead) {
          for (const bullet of game.bullets) {
            if (bullet.hit) continue;

            if (overlaps(
              { x: bullet.x, y: bullet.y, w: bullet.w, h: bullet.h },
              {
                x: game.boss.x,
                y: game.boss.y,
                w: game.boss.w,
                h: game.boss.h,
              }
            )) {
              bullet.hit = true;
              game.boss.hp -= 1;

              if (game.boss.hp <= 0) {
                const defeatedBoss = game.boss;
                defeatedBoss.dead = true;
                game.score += defeatedBoss.reward;

                for (let i = 0; i < 40; i++) {
                  game.particles.push({
                    x: defeatedBoss.x + defeatedBoss.w / 2,
                    y: defeatedBoss.y + defeatedBoss.h / 2,
                    vx: (Math.random() - 0.5) * 10,
                    vy: (Math.random() - 0.5) * 10,
                    life: 45,
                  });
                }

                game.stage += 1;
                game.nextBossScore =
                  game.score + 1200 + game.stage * 500;

                game.boss = null;
                game.bossWarning = false;
                game.turretSpawn = 180;
              }

              break;
            }
          }
        }

        game.bullets = game.bullets.filter(
          (bullet) => !bullet.hit && bullet.x < W + 30
        );

        // Update particles.
        game.particles.forEach((particle) => {
          particle.x += particle.vx * delta;
          particle.y += particle.vy * delta;
          particle.life -= delta;
        });

        game.particles = game.particles.filter(
          (particle) => particle.life > 0
        );

        // Player collision box.
        const playerBox = {
          x: player.x + 5,
          y: player.y + 4,
          w: PLAYER_W - 10,
          h: PLAYER_H - 8,
        };

        // Collision with obstacles.
        for (const o of game.obstacles) {
          if (o.x < 0 || o.w <= 0) continue;

          let enemyBox;

          if (o.type === "mine") {
            enemyBox = {
              x: o.x + 4,
              y: o.y + 4,
              w: o.w - 8,
              h: o.h - 8,
            };
          } else if (o.type === "laser") {
            enemyBox = {
              x: o.x,
              y: o.y - 2,
              w: o.w,
              h: o.h + 4,
            };
          } else {
            enemyBox = {
              x: o.x + 3,
              y: o.y + 3,
              w: o.w - 6,
              h: o.h - 6,
            };
          }

          if (overlaps(playerBox, enemyBox)) {
            if (player.shield) {
              player.shield = false;
              player.shieldUntil = 0;
              o.x = -100;
              o.w = 0;
            } else {
              finishRun();
              break;
            }
          }
        }

        // Enemy bullets hit player.
        for (const bullet of game.enemyBullets) {
          if (bullet.hit) continue;

          const bulletBox = {
            x: bullet.x,
            y: bullet.y,
            w: bullet.w,
            h: bullet.h,
          };

          if (overlaps(playerBox, bulletBox)) {
            bullet.hit = true;

            if (player.shield) {
              player.shield = false;
              player.shieldUntil = 0;
            } else {
              finishRun();
              break;
            }
          }
        }

        game.enemyBullets = game.enemyBullets.filter(
          (bullet) =>
            !bullet.hit &&
            bullet.x > -30 &&
            bullet.x < W + 30 &&
            bullet.y > -30 &&
            bullet.y < H + 30
        );

        // Collect Base coins only while airborne.
        for (const coin of game.coins) {
          if (coin.taken) continue;

          const distance = Math.hypot(
            player.x + PLAYER_W / 2 - coin.x,
            player.y + PLAYER_H / 2 - coin.y
          );

          const airborne = !player.grounded && player.jumps > 0;
          const magnetActive = timestamp < player.magnetUntil;

          if (magnetActive && distance < 145 && distance > 20) {
            const dx = player.x + PLAYER_W / 2 - coin.x;
            const dy = player.y + PLAYER_H / 2 - coin.y;
            const length = Math.max(1, Math.hypot(dx, dy));

            coin.x += (dx / length) * 4 * delta;
            coin.y += (dy / length) * 4 * delta;
          }

          if (airborne && distance < 28) {
            coin.taken = true;
            game.score += COIN_SCORE;
          }
        }

        // Collect powerups.
        for (const powerup of game.powerups) {
          if (powerup.taken) continue;

          const distance = Math.hypot(
            player.x + PLAYER_W / 2 - powerup.x,
            player.y + PLAYER_H / 2 - powerup.y
          );

          if (distance < 32) {
            powerup.taken = true;

            if (powerup.type === "shield") {
              player.shield = true;
              player.shieldUntil = timestamp + POWERUP_DURATION;
            }

            if (powerup.type === "magnet") {
              player.magnetUntil = timestamp + POWERUP_DURATION;
            }
          }
        }

        // Remove offscreen objects.
        game.obstacles = game.obstacles.filter((o) => o.x + o.w > -30);
        game.turrets = game.turrets.filter((turret) => !turret.dead);
        game.coins = game.coins.filter(
          (coin) => !coin.taken && coin.x + coin.r > -30
        );
        game.powerups = game.powerups.filter(
          (powerup) => !powerup.taken && powerup.x + powerup.r > -30
        );

        if (game.frame % 5 === 0) {
          setScore(Math.floor(game.score));
        }
      }

      // Draw game objects.
      if (game) {
        game.coins.forEach((coin) => drawCoin(ctx, coin));
        game.powerups.forEach((powerup) => drawPowerUp(ctx, powerup));

        game.obstacles.forEach((o) => {
          if (o.type === "mine") drawMine(ctx, o);

          if (o.type === "bot" || o.type === "fastbot") {
            drawBot(ctx, o);
          }

          if (o.type === "laser") drawLaser(ctx, o);

          if (["drone", "armoredDrone", "hunter"].includes(o.type)) {
            drawDrone(ctx, o);
          }
        });

        game.turrets.forEach((turret) => drawTurret(ctx, turret));

        if (game.boss) {
          drawBoss(ctx, game.boss);
        }

        drawParticles(ctx, game.particles);
        game.bullets.forEach((bullet) => drawBullet(ctx, bullet));
        game.enemyBullets.forEach((bullet) => drawEnemyBullet(ctx, bullet));

        drawPlayer(ctx, game.player, timestamp);

        if (status === "playing") {
          ctx.font = "bold 11px system-ui";
          ctx.textAlign = "left";

          if (game.player.shield) {
            ctx.fillStyle = "#42e8ff";
            ctx.fillText("SHIELD ACTIVE", 18, 24);
          }

          if (timestamp < game.player.magnetUntil) {
            ctx.fillStyle = "#c18aff";
            ctx.fillText("MAGNET ACTIVE", 18, 42);
          }

          ctx.textAlign = "right";
          ctx.fillStyle = "#8ab9f7";
          ctx.fillText(`STAGE ${game.stage}`, W - 18, 24);

          if (game.boss) {
            ctx.textAlign = "center";
            ctx.fillStyle = "#ff6688";
            ctx.font = "bold 13px system-ui";
            ctx.fillText("BOSS FIGHT", W / 2, 25);
          }

          if (game.bossWarningTimer > 0) {
            game.bossWarningTimer -= 1;
            ctx.textAlign = "center";
            ctx.fillStyle = "#ff426f";
            ctx.font = "900 26px system-ui";
            ctx.shadowBlur = 18;
            ctx.shadowColor = "#ff174f";
            ctx.fillText("BOSS INCOMING!", W / 2, 72);
            ctx.shadowBlur = 0;
          }
        }
      } else {
        drawPlayer(
          ctx,
          {
            x: 92,
            y: GROUND_Y - PLAYER_H,
            shield: false,
            shieldUntil: 0,
          },
          timestamp
        );
      }

      if (status !== "playing") {
        drawOverlay();
      }

      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);

    return () => cancelAnimationFrame(raf);
  }, [status, finishRun]);

  const remainingSeconds = checkInInfo?.nextCheckInAt
    ? Math.max(0, Math.ceil((checkInInfo.nextCheckInAt - now) / 1000))
    : 0;

  const canStartWithoutTransaction =
    checkInInfo &&
    !checkInInfo.canCheckIn &&
    remainingSeconds > 0;

  return (
    <main className="page">
      <style>{`
        .game-shell:fullscreen {
          width: 100vw;
          height: 100vh;
          max-width: none;
          margin: 0;
          padding: clamp(12px, 3vh, 30px);
          box-sizing: border-box;
          display: flex;
          flex-direction: column;
          justify-content: center;
          gap: clamp(10px, 2vh, 22px);
          background: #050d1c;
          overflow: auto;
          border-radius: 0;
        }

        .game-shell:fullscreen .stats {
          width: min(100%, 1100px);
          margin-left: auto;
          margin-right: auto;
        }

        .game-shell:fullscreen canvas {
          display: block;
          width: min(100%, calc((100vh - 190px) * 1.7142857));
          height: auto;
          max-height: calc(100vh - 190px);
          object-fit: contain;
          margin: 0 auto;
        }

        .game-shell:fullscreen .controls,
        .game-shell:fullscreen .mobile-game-controls {
          width: min(100%, 1100px);
          margin-left: auto;
          margin-right: auto;
        }

        .fullscreen-button {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 7px;
          white-space: nowrap;
        }

        @media (max-width: 600px) {
          .game-shell:fullscreen {
            padding: 8px;
            gap: 12px;
          }

          .game-shell:fullscreen canvas {
            width: 100%;
            max-height: calc(100vh - 150px);
          }
        }
      `}</style>

      <header className="topbar">
        <a className="brand" href="#">
          <span className="base-mark">—</span> BASE RUSH
        </a>

        <div className="topbar-right">
          <span className="network">
            <i /> BUILT FOR BASE
          </span>

          {wallet ? (
            <div className="wallet-connected">
              <span className="wallet-indicator" />
              <span className="wallet-address">
                {wallet.slice(0, 6)}...{wallet.slice(-4)}
              </span>

              <button
                className="wallet-disconnect"
                onClick={disconnectWallet}
                title="Disconnect"
              >
                ×
              </button>
            </div>
          ) : (
            <div className="wallet-area">
              <button
                className="wallet-button"
                onClick={() => {
                  setWalletError("");
                  setProviders(getWalletProviders());
                  setWalletMenu((open) => !open);
                }}
              >
                <Wallet size={15} />
                CONNECT WALLET
                <ChevronDown size={14} />
              </button>

              {walletMenu && (
                <div className="wallet-menu">
                  {providers.length ? (
                    providers.map((item, index) => (
                      <button
                        className="wallet-option"
                        key={`${item.name}-${index}`}
                        onClick={() => connectWallet(item)}
                      >
                        <Wallet size={16} />
                        {item.name}
                      </button>
                    ))
                  ) : (
                    <div className="wallet-empty">
                      No supported wallet detected.
                      <br />
                      Install Rabby or MetaMask.
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </header>

      {walletError && (
        <div className="wallet-error">
          {walletError}
          <button onClick={() => setWalletError("")}>×</button>
        </div>
      )}

      <section className="checkin-panel">
        <div className="checkin-heading">
          <div className="checkin-icon">
            <Clock size={18} />
          </div>

          <div>
            <strong>DAILY ONCHAIN CHECK-IN</strong>
            <span>One transaction every 24 hours</span>
          </div>
        </div>

        {!wallet ? (
          <p className="checkin-description">
            Connect your wallet to check in and start your run.
          </p>
        ) : !checkInInfo ? (
          <p className="checkin-description">
            Reading your onchain check-in status...
          </p>
        ) : checkInInfo.canCheckIn ? (
          <div className="checkin-status available">
            <CheckCircle size={16} />
            Daily check-in available. Your next run requires one Base transaction.
          </div>
        ) : (
          <div className="checkin-status active">
            <CheckCircle size={16} />
            Daily check-in completed. You can play without another transaction.
          </div>
        )}

        {canStartWithoutTransaction && (
          <div className="checkin-countdown">
            <span>Next transaction available in</span>
            <strong>{formatTime(remainingSeconds)}</strong>
          </div>
        )}

        {checkInMessage && (
          <p className="checkin-message">{checkInMessage}</p>
        )}

        {pendingTx && (
          <a
            className="transaction-link"
            href={`https://basescan.org/tx/${pendingTx}`}
            target="_blank"
            rel="noreferrer"
          >
            View check-in transaction <ExternalLink size={13} />
          </a>
        )}
      </section>

      <section className="hero">
        <div className="eyebrow">
          <Zap size={14} /> THE ONCHAIN ARCADE
        </div>

        <h1>
          RUN THE <em>BASE</em>.
        </h1>

        <p>Jump for Base. Fight the machines. Beat your best.</p>
      </section>

      <section className="game-shell" ref={gameShellRef}>
        <div className="stats">
          <div>
            <small>SCORE</small>
            <strong>{score.toLocaleString()}</strong>
          </div>

          <div className="best">
            <Trophy size={16} />
            <span>
              <small>PERSONAL BEST</small>
              <strong>{best.toLocaleString()}</strong>
            </span>
          </div>
        </div>

        <canvas
          ref={canvasRef}
          width={W}
          height={H}
          onContextMenu={(event) => event.preventDefault()}
          onPointerDown={(event) => {
            if (event.button === 2) {
              shoot(event);
              return;
            }
            jump();
          }}
          aria-label="Base Rush game"
        />

        <div className="controls">
          <div className="control-hint">
            <strong>A LEFT / D RIGHT</strong>
            <span>MOVE</span>
          </div>

          <div className="control-hint">
            <strong>LEFT CLICK / SPACE</strong>
            <span>JUMP</span>
          </div>

          <button
            onClick={status === "playing" ? finishRun : handleStart}
            disabled={starting}
          >
            {status === "playing" ? (
              <>
                <RotateCcw size={16} /> END RUN
              </>
            ) : starting ? (
              <>
                <Clock size={16} /> PROCESSING...
              </>
            ) : (
              <>
                <Play size={16} fill="currentColor" />
                {status === "over" ? "PLAY AGAIN" : "START GAME"}
              </>
            )}
          </button>

          <button
            className="fullscreen-button"
            onClick={toggleFullscreen}
            type="button"
            title={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
          >
            {isFullscreen ? (
              <>
                <Minimize2 size={16} />
                EXIT FULLSCREEN
              </>
            ) : (
              <>
                <Maximize2 size={16} />
                FULLSCREEN
              </>
            )}
          </button>

          <div className="control-hint">
            <strong>RIGHT CLICK / F</strong>
            <span>SHOOT</span>
          </div>
        </div>

        <div className="mobile-game-controls">
          <button onClick={jump}>
            <ArrowUp size={18} /> JUMP
          </button>

          <button onClick={shoot}>
            <Crosshair size={18} /> FIRE
          </button>
        </div>
      </section>

      <section className="powerup-legend">
        <div>
          <Shield size={16} />
          <span>SHIELD</span>
          <small>Blocks one hit</small>
        </div>

        <div>
          <Magnet size={16} />
          <span>MAGNET</span>
          <small>Attracts Base tokens</small>
        </div>
      </section>

      <section className="score-rules">
        <strong>HOW TO SCORE</strong>
        <p>
          +100 points for every Base token collected while jumping.
          Destroy enemy robots for bonus points. Defeat each boss to
          unlock the next stage and earn a larger reward.
        </p>
      </section>

      <section className="leaderboard-section">
        <button
          className="leaderboard-toggle"
          onClick={() => {
            setLeaderboardOpen((open) => !open);
            loadLeaderboard();
          }}
        >
          <Trophy size={17} />
          {leaderboardOpen ? "HIDE LEADERBOARD" : "VIEW LEADERBOARD"}
          <ChevronDown size={16} />
        </button>

        {leaderboardOpen && (
          <div className="leaderboard-panel">
            <h2>TOP 50 PLAYERS</h2>

            {!wallet && (
              <p className="leaderboard-note">
                Connect your wallet to submit your score.
              </p>
            )}

            {leaderboardLoading ? (
              <p>Loading leaderboard...</p>
            ) : leaderboardError ? (
              <p>{leaderboardError}</p>
            ) : leaderboard.length === 0 ? (
              <p>No players yet. Be the first to set a record!</p>
            ) : (
              <div className="leaderboard-list">
                {leaderboard.map((player, index) => (
                  <div
                    className="leaderboard-row"
                    key={player.wallet}
                  >
                    <span className="leaderboard-rank">
                      #{index + 1}
                    </span>

                    <span className="leaderboard-wallet">
                      {player.wallet.slice(0, 6)}...
                      {player.wallet.slice(-4)}
                    </span>

                    <strong>
                      {Number(player.best_score).toLocaleString()}
                    </strong>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      <footer>
        <span>
          BASE RUSH <b>0.8.0</b>
        </span>

        <span>
          {wallet
            ? "WALLET CONNECTED · BASE"
            : "CONNECT WALLET TO START"}
        </span>
      </footer>
    </main>
  );
}
