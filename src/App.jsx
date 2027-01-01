
import React, { useCallback, useEffect, useRef, useState } from "react";
import { BrowserProvider, Contract } from "ethers";
import {
  ArrowUp,
  Play,
  RotateCcw,
  Trophy,
  Zap,
  Wallet,
  ChevronDown,
  Clock,
  CheckCircle,
  ExternalLink,
  Shield,
  Magnet,
} from "lucide-react";

const W = 720;
const H = 420;
const PLAYER_W = 34;
const PLAYER_H = 42;
const GROUND_Y = H - 42;

const BASE_CHAIN_ID = "0x2105";
const CONTRACT_ADDRESS =
  "0xeA369f02039412D0178EB21f048FAadf0Df5C514";

const CONTRACT_ABI = [
  "function checkIn() external",
  "function canCheckIn(address player) external view returns (bool)",
  "function lastCheckIn(address player) external view returns (uint256)",
  "function CHECK_IN_INTERVAL() external view returns (uint256)",
];

const POWERUP_DURATION = 7000;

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

  return (
    error?.shortMessage ||
    error?.reason ||
    error?.message ||
    "Something went wrong."
  );
}

// ---------- Game helpers ----------

function getDifficulty(score) {
  return Math.min(1, score / 2200);
}

function getGameSpeed(score) {
  return Math.min(8.5, 4.2 + score / 650);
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
      shieldUsed: false,
      shieldUntil: 0,
      magnetUntil: 0,
    },
    obstacles: [],
    coins: [],
    powerups: [],
    particles: [],
    frame: 0,
    score: 0,
    speed: 4.2,
    spawn: 65,
    coinSpawn: 35,
    powerupSpawn: 650,
    ended: false,
    finished: false,
    lastTime: 0,
  };
}

function rectsOverlap(a, b) {
  return (
    a.x < b.x + b.w &&
    a.x + a.w > b.x &&
    a.y < b.y + b.h &&
    a.y + a.h > b.y
  );
}

function spawnObstacle(game) {
  const score = game.score;
  const difficulty = getDifficulty(score);

  const available = ["mine", "bot"];

  if (score >= 700) available.push("laser");
  if (score >= 1200) available.push("drone");

  // Keep the obstacle selection progressive.
  const roll = Math.random();
  let type = "mine";

  if (score < 300) {
    type = roll < 0.75 ? "mine" : "bot";
  } else if (score < 700) {
    type = roll < 0.48 ? "mine" : "bot";
  } else if (score < 1200) {
    type = roll < 0.38 ? "mine" : roll < 0.72 ? "bot" : "laser";
  } else {
    type = available[Math.floor(Math.random() * available.length)];
  }

  const x = W + 25;

  if (type === "mine") {
    const size = 27 + Math.random() * 9;

    game.obstacles.push({
      type,
      x,
      y: GROUND_Y - size,
      w: size,
      h: size,
      rotation: 0,
    });
  }

  if (type === "bot") {
    game.obstacles.push({
      type,
      x,
      y: GROUND_Y - 38,
      w: 36,
      h: 38,
      phase: Math.random() * 6,
    });
  }

  if (type === "laser") {
    game.obstacles.push({
      type,
      x,
      y: GROUND_Y - 62,
      w: 72,
      h: 9,
      phase: Math.random() * 6,
    });
  }

  if (type === "drone") {
    const height = 125 + Math.random() * 85;

    game.obstacles.push({
      type,
      x,
      y: GROUND_Y - height,
      w: 43,
      h: 27,
      baseY: GROUND_Y - height,
      phase: Math.random() * 6,
    });
  }

  const baseGap = 100 - difficulty * 24;
  game.spawn = Math.max(52, baseGap + Math.random() * 40);
}

function spawnCoin(game) {
  game.coins.push({
    x: W + 15,
    y: GROUND_Y - 95 - Math.random() * 145,
    r: 10,
    spin: Math.random() * 6,
    taken: false,
  });
}

function spawnPowerUp(game) {
  const type = Math.random() < 0.5 ? "shield" : "magnet";

  game.powerups.push({
    type,
    x: W + 20,
    y: GROUND_Y - 105 - Math.random() * 115,
    r: 15,
    phase: Math.random() * 6,
    taken: false,
  });

  game.powerupSpawn = 650 + Math.random() * 450;
}

// ---------- Drawing helpers ----------

function drawMine(ctx, obstacle) {
  const cx = obstacle.x + obstacle.w / 2;
  const cy = obstacle.y + obstacle.h / 2;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(obstacle.rotation);

  ctx.shadowBlur = 17;
  ctx.shadowColor = "#ff315d";
  ctx.fillStyle = "#e82e57";
  ctx.strokeStyle = "#ff9caf";
  ctx.lineWidth = 2;

  ctx.beginPath();

  for (let i = 0; i < 16; i++) {
    const angle = (Math.PI * 2 * i) / 16;
    const radius = i % 2 === 0 ? obstacle.w * 0.53 : obstacle.w * 0.36;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;

    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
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

function drawBot(ctx, obstacle) {
  const bob = Math.sin(obstacle.phase) * 2;

  ctx.save();
  ctx.shadowBlur = 16;
  ctx.shadowColor = "#ff315d";

  ctx.fillStyle = "#a51f49";
  ctx.strokeStyle = "#ff7195";
  ctx.lineWidth = 2;

  ctx.beginPath();
  ctx.roundRect(
    obstacle.x,
    obstacle.y + bob,
    obstacle.w,
    obstacle.h,
    7
  );
  ctx.fill();
  ctx.stroke();

  ctx.shadowBlur = 0;
  ctx.fillStyle = "#ffb5c7";
  ctx.fillRect(obstacle.x + 7, obstacle.y + 11 + bob, 6, 5);
  ctx.fillRect(obstacle.x + 23, obstacle.y + 11 + bob, 6, 5);

  ctx.fillStyle = "#57162d";
  ctx.fillRect(obstacle.x + 10, obstacle.y + 27 + bob, 16, 3);

  ctx.restore();
}

function drawLaser(ctx, obstacle) {
  const pulse = 0.65 + Math.sin(obstacle.phase) * 0.25;

  ctx.save();

  // Laser support columns
  ctx.fillStyle = "#7134b9";
  ctx.shadowBlur = 12;
  ctx.shadowColor = "#a64cff";

  ctx.fillRect(obstacle.x + 3, obstacle.y - 17, 7, 62);
  ctx.fillRect(obstacle.x + obstacle.w - 10, obstacle.y - 17, 7, 62);

  // Laser beam
  ctx.globalAlpha = pulse;
  ctx.fillStyle = "#ff315d";
  ctx.shadowBlur = 22;
  ctx.shadowColor = "#ff315d";
  ctx.fillRect(obstacle.x, obstacle.y, obstacle.w, obstacle.h);

  ctx.fillStyle = "#ffd8e1";
  ctx.fillRect(obstacle.x, obstacle.y + 3, obstacle.w, 3);

  ctx.restore();
}

function drawDrone(ctx, obstacle) {
  const bob = Math.sin(obstacle.phase) * 7;

  ctx.save();
  ctx.translate(obstacle.x, obstacle.y + bob);

  ctx.shadowBlur = 18;
  ctx.shadowColor = "#bd55ff";

  ctx.fillStyle = "#6331a5";
  ctx.strokeStyle = "#d39aff";
  ctx.lineWidth = 2;

  ctx.beginPath();
  ctx.roundRect(0, 4, obstacle.w, obstacle.h - 7, 9);
  ctx.fill();
  ctx.stroke();

  ctx.shadowBlur = 0;

  // Drone wings
  ctx.fillStyle = "#a85cff";
  ctx.fillRect(-8, 8, 10, 5);
  ctx.fillRect(obstacle.w - 2, 8, 10, 5);

  // Eye
  ctx.fillStyle = "#ff426f";
  ctx.shadowBlur = 12;
  ctx.shadowColor = "#ff426f";
  ctx.beginPath();
  ctx.arc(obstacle.w / 2, 15, 5, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawCoin(ctx, coin) {
  if (coin.taken) return;

  ctx.save();
  ctx.translate(coin.x, coin.y);
  ctx.rotate(Math.sin(coin.spin) * 0.25);

  ctx.shadowBlur = 18;
  ctx.shadowColor = "#4b9dff";
  ctx.fillStyle = "#2f86ff";

  ctx.beginPath();
  ctx.arc(0, 0, coin.r, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "#b9dcff";
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = "#fff";
  ctx.font = "bold 12px Arial";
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

function drawPlayer(ctx, player, now) {
  const centerX = player.x + PLAYER_W / 2;
  const centerY = player.y + PLAYER_H / 2;

  ctx.save();

  if (player.shield && now < player.shieldUntil) {
    ctx.beginPath();
    ctx.arc(centerX, centerY, 31, 0, Math.PI * 2);
    ctx.strokeStyle = "#42e8ff";
    ctx.lineWidth = 3;
    ctx.shadowBlur = 20;
    ctx.shadowColor = "#42e8ff";
    ctx.stroke();
  }

  ctx.shadowBlur = 20;
  ctx.shadowColor = "#4b9dff";
  ctx.fillStyle = "#2f86ff";

  ctx.beginPath();
  ctx.roundRect(player.x, player.y, PLAYER_W, PLAYER_H, 10);
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.fillStyle = "#fff";
  ctx.font = "bold 19px Arial";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("B", centerX, centerY + 1);

  ctx.restore();
}

// ---------- Main App ----------

export default function App() {
  const canvasRef = useRef(null);
  const gameRef = useRef(null);
  const startingRef = useRef(false);

  const [status, setStatus] = useState("ready");
  const [score, setScore] = useState(0);

  const [best, setBest] = useState(() => {
    try {
      return Number(localStorage.getItem("base-rush-best") || 0);
    } catch {
      return 0;
    }
  });

  // Wallet
  const [wallet, setWallet] = useState("");
  const [walletProvider, setWalletProvider] = useState(null);
  const [walletName, setWalletName] = useState("");
  const [walletError, setWalletError] = useState("");
  const [walletMenu, setWalletMenu] = useState(false);
  const [providers, setProviders] = useState([]);

  // Onchain check-in
  const [checkInInfo, setCheckInInfo] = useState(null);
  const [starting, setStarting] = useState(false);
  const [pendingTx, setPendingTx] = useState("");
  const [checkInMessage, setCheckInMessage] = useState("");
  const [now, setNow] = useState(Date.now());

  // Leaderboard
  const [leaderboard, setLeaderboard] = useState([]);
  const [leaderboardOpen, setLeaderboardOpen] = useState(false);
  const [leaderboardLoading, setLeaderboardLoading] = useState(false);
  const [leaderboardError, setLeaderboardError] = useState("");

  // Wallet detection
  useEffect(() => {
    const detect = () => setProviders(getWalletProviders());

    detect();
    window.addEventListener("ethereum#initialized", detect);

    return () => {
      window.removeEventListener("ethereum#initialized", detect);
    };
  }, []);

  // Countdown
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Read onchain check-in status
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
          nextCheckInAt:
            lastTimestamp > 0
              ? (lastTimestamp + intervalSeconds) * 1000
              : 0,
        });

        setWalletError("");
      } catch (error) {
        console.error("Check-in status error:", error);
        setCheckInInfo(null);
        setWalletError(
          "Could not read the Base Rush contract. Please try again."
        );
      }
    },
    [wallet, walletProvider]
  );

  // Wallet listeners
  useEffect(() => {
    if (!walletProvider) return;

    const onAccountsChanged = (accounts) => {
      const account = accounts?.[0] || "";

      setWallet(account);
      setCheckInInfo(null);
      setCheckInMessage("");
      setPendingTx("");
      setWalletError("");

      if (!account) {
        setWalletProvider(null);
        setWalletName("");
      }
    };

    const onChainChanged = (chainId) => {
      setCheckInInfo(null);

      if (chainId !== BASE_CHAIN_ID) {
        setWalletError("Please switch to Base Mainnet.");
      } else {
        setWalletError("");
      }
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

  // Connect wallet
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
              params: [
                {
                  chainId: BASE_CHAIN_ID,
                  chainName: "Base",
                  nativeCurrency: {
                    name: "Ether",
                    symbol: "ETH",
                    decimals: 18,
                  },
                  rpcUrls: ["https://mainnet.base.org"],
                  blockExplorerUrls: ["https://basescan.org"],
                },
              ],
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

  // Leaderboard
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
      setLeaderboardError(
        error.message || "Could not load leaderboard."
      );
    } finally {
      setLeaderboardLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLeaderboard();
  }, [loadLeaderboard]);

  // Finish game and save score
  const finishRun = useCallback(async () => {
    const game = gameRef.current;

    if (!game || game.finished) return;

    game.finished = true;
    game.ended = true;

    const finalScore = Math.floor(game.score);

    setScore(finalScore);
    setStatus("over");

    setBest((old) => {
      const next = Math.max(old, finalScore);

      try {
        localStorage.setItem("base-rush-best", String(next));
      } catch {
        // Storage may be unavailable.
      }

      return next;
    });

    if (!wallet) return;

    try {
      const response = await fetch("/api/leaderboard", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          wallet,
          score: finalScore,
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || "Score submission failed.");
      }

      await loadLeaderboard();
    } catch (error) {
      setLeaderboardError(
        error.message || "Score submission failed."
      );
    }
  }, [wallet, loadLeaderboard]);

  // Start game
  const startGame = useCallback(() => {
    gameRef.current = createGame();
    setScore(0);
    setStatus("playing");
  }, []);

  // Daily check-in before starting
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
      console.error("Daily check-in error:", error);
      setWalletError(getErrorMessage(error));
      setCheckInMessage(
        "Game not started. Check-in was not completed."
      );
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

  // Double Jump
  const jump = useCallback(() => {
    if (status === "ready" || status === "over") {
      handleStart();
      return;
    }

    const game = gameRef.current;
    if (!game || status !== "playing" || game.ended) return;

    if (game.player.jumps < 2) {
      game.player.vy =
        game.player.jumps === 0 ? -12.5 : -11.5;

      game.player.grounded = false;
      game.player.jumps++;
    }
  }, [status, handleStart]);

  // Keyboard
  useEffect(() => {
    const onKey = (event) => {
      if (["Space", "ArrowUp", "KeyW"].includes(event.code)) {
        event.preventDefault();
        if (!event.repeat) jump();
      }

      if (event.code === "Enter" && status !== "playing") {
        event.preventDefault();
        handleStart();
      }
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [jump, handleStart, status]);

  // ---------- Game engine ----------
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    let raf;

    const drawBackground = () => {
      const bg = ctx.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, "#0b2450");
      bg.addColorStop(1, "#071126");

      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      // Cyber grid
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

      // Ground
      ctx.fillStyle = "#132b50";
      ctx.fillRect(0, H - 40, W, 40);

      ctx.fillStyle = "#2d83ff";
      ctx.shadowBlur = 12;
      ctx.shadowColor = "#2d83ff";
      ctx.fillRect(0, H - 42, W, 2);
      ctx.shadowBlur = 0;
    };

    const drawOverlay = () => {
      ctx.fillStyle = "rgba(3,10,25,.55)";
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
          ? "Tap restart or press space to try again"
          : "Double jump. Dodge the cyber enemies.",
        W / 2,
        204
      );
    };

    const draw = (timestamp) => {
      const game = gameRef.current;

      drawBackground();

      if (game && status === "playing" && !game.ended) {
        const delta = game.lastTime
          ? Math.min((timestamp - game.lastTime) / 16.67, 2)
          : 1;

        game.lastTime = timestamp;
        game.frame++;

        game.speed = getGameSpeed(game.score);
        const speed = game.speed * delta;

        const player = game.player;

        // Player physics
        player.vy += 0.62 * delta;
        player.y += player.vy * delta;

        if (player.y >= GROUND_Y - PLAYER_H) {
          player.y = GROUND_Y - PLAYER_H;
          player.vy = 0;
          player.grounded = true;
          player.jumps = 0;
        }

        // Expire powerups
        if (timestamp >= player.shieldUntil) {
          player.shield = false;
        }

        // Spawn obstacles
        game.spawn -= delta;

        if (game.spawn <= 0) {
          spawnObstacle(game);
        }

        // Spawn coins
        game.coinSpawn -= delta;

        if (game.coinSpawn <= 0) {
          spawnCoin(game);
          game.coinSpawn = 45 + Math.random() * 45;
        }

        // Spawn powerups less frequently
        game.powerupSpawn -= delta;

        if (game.powerupSpawn <= 0) {
          spawnPowerUp(game);
        }

        // Move obstacles
        game.obstacles.forEach((obstacle) => {
          obstacle.x -= speed;

          if (obstacle.type === "mine") {
            obstacle.rotation += 0.055 * delta;
          }

          if (obstacle.type === "drone") {
            obstacle.phase += 0.055 * delta;
            obstacle.y =
              obstacle.baseY + Math.sin(obstacle.phase) * 7;
          }

          if (obstacle.type === "bot") {
            obstacle.phase += 0.07 * delta;
          }

          if (obstacle.type === "laser") {
            obstacle.phase += 0.09 * delta;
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

        game.obstacles = game.obstacles.filter(
          (obstacle) => obstacle.x + obstacle.w > -20
        );

        game.coins = game.coins.filter(
          (coin) => coin.x + coin.r > -20
        );

        game.powerups = game.powerups.filter(
          (powerup) => powerup.x + powerup.r > -20
        );

        // Player collision box
        const playerBox = {
          x: player.x + 5,
          y: player.y + 4,
          w: PLAYER_W - 10,
          h: PLAYER_H - 8,
        };

        // Obstacle collision
        for (const obstacle of game.obstacles) {
          let hitBox;

          if (obstacle.type === "mine") {
            hitBox = {
              x: obstacle.x + 4,
              y: obstacle.y + 4,
              w: obstacle.w - 8,
              h: obstacle.h - 8,
            };
          } else if (obstacle.type === "laser") {
            hitBox = {
              x: obstacle.x,
              y: obstacle.y - 2,
              w: obstacle.w,
              h: obstacle.h + 4,
            };
          } else {
            hitBox = {
              x: obstacle.x + 3,
              y: obstacle.y + 3,
              w: obstacle.w - 6,
              h: obstacle.h - 6,
            };
          }

          if (rectsOverlap(playerBox, hitBox)) {
            if (player.shield) {
              player.shield = false;
              player.shieldUntil = 0;

              // Remove the obstacle that consumed the shield.
              obstacle.x = -100;
              obstacle.w = 0;

              game.score += 25;
            } else {
              finishRun();
              break;
            }
          }
        }

        // Coin collection
        for (const coin of game.coins) {
          if (coin.taken) continue;

          const distance = Math.hypot(
            player.x + PLAYER_W / 2 - coin.x,
            player.y + PLAYER_H / 2 - coin.y
          );

          const magnetActive =
            timestamp < player.magnetUntil;

          if (distance < (magnetActive ? 125 : 25)) {
            if (magnetActive && distance > 25) {
              const dx = player.x + PLAYER_W / 2 - coin.x;
              const dy = player.y + PLAYER_H / 2 - coin.y;
              const length = Math.max(1, Math.hypot(dx, dy));

              coin.x += (dx / length) * 4 * delta;
              coin.y += (dy / length) * 4 * delta;
            } else {
              coin.taken = true;
              game.score += 100;
            }
          }
        }

        // Powerup collection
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

            game.score += 50;
          }
        }

        // Passive score
        game.score += 0.18 * delta;

        if (game.frame % 8 === 0) {
          setScore(Math.floor(game.score));
        }
      }

      // Draw all entities
      if (game) {
        game.coins.forEach((coin) => drawCoin(ctx, coin));
        game.powerups.forEach((powerup) =>
          drawPowerUp(ctx, powerup)
        );

        game.obstacles.forEach((obstacle) => {
          if (obstacle.type === "mine") drawMine(ctx, obstacle);
          if (obstacle.type === "bot") drawBot(ctx, obstacle);
          if (obstacle.type === "laser") drawLaser(ctx, obstacle);
          if (obstacle.type === "drone") drawDrone(ctx, obstacle);
        });

        drawPlayer(ctx, game.player, timestamp);

        // Active powerup indicators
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

          // Difficulty label
          const difficulty = getDifficulty(game.score);
          const level =
            difficulty < 0.14
              ? "LEVEL 1"
              : difficulty < 0.32
              ? "LEVEL 2"
              : difficulty < 0.55
              ? "LEVEL 3"
              : difficulty < 0.8
              ? "LEVEL 4"
              : "MAX LEVEL";

          ctx.textAlign = "right";
          ctx.fillStyle = "#8ab9f7";
          ctx.fillText(level, W - 18, 24);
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

  // Cooldown
  const remainingSeconds = checkInInfo?.nextCheckInAt
    ? Math.max(
        0,
        Math.ceil((checkInInfo.nextCheckInAt - now) / 1000)
      )
    : 0;

  const canStartWithoutTransaction =
    checkInInfo &&
    !checkInInfo.canCheckIn &&
    remainingSeconds > 0;

  return (
    <main className="page">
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
                title="Disconnect from Base Rush"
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
            {walletError
              ? "Waiting for Base Mainnet connection..."
              : "Reading your onchain check-in status..."}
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

        <p>Collect blue. Dodge red. Beat your best.</p>
      </section>

      <section className="game-shell">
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
          onPointerDown={jump}
          aria-label="Base Rush cyber arcade. Tap or press space to jump."
        />

        <div className="controls">
          <span>SPACE / ↑ TO JUMP</span>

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

          <span>DOUBLE JUMP ENABLED</span>
        </div>

        <button className="mobile-jump" onClick={jump}>
          <ArrowUp size={18} /> JUMP
        </button>
      </section>

      {/* Powerup legend */}
      <section className="powerup-legend">
        <div>
          <Shield size={16} />
          <span>SHIELD</span>
          <small>Blocks one hit</small>
        </div>

        <div>
          <Magnet size={16} />
          <span>MAGNET</span>
          <small>Attracts blue coins</small>
        </div>
      </section>

      {/* Leaderboard */}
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
          BASE RUSH <b>0.5.0</b>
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
