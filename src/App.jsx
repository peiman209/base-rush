
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  Play,
  RotateCcw,
  Trophy,
  Zap,
  Wallet,
  ChevronDown,
} from "lucide-react";

const W = 720;
const H = 420;
const PLAYER_W = 34;
const PLAYER_H = 42;
const BASE_CHAIN_ID = "0x2105";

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

export default function App() {
  const canvasRef = useRef(null);
  const gameRef = useRef(null);

  const [status, setStatus] = useState("ready");
  const [score, setScore] = useState(0);

  const [best, setBest] = useState(() => {
    try {
      return Number(localStorage.getItem("base-rush-best") || 0);
    } catch {
      return 0;
    }
  });

  // Wallet state
  const [wallet, setWallet] = useState("");
  const [walletProvider, setWalletProvider] = useState(null);
  const [walletName, setWalletName] = useState("");
  const [walletError, setWalletError] = useState("");
  const [walletMenu, setWalletMenu] = useState(false);
  const [providers, setProviders] = useState([]);

  // Leaderboard state
  const [leaderboard, setLeaderboard] = useState([]);
  const [leaderboardOpen, setLeaderboardOpen] = useState(false);
  const [leaderboardLoading, setLeaderboardLoading] = useState(false);
  const [leaderboardError, setLeaderboardError] = useState("");

  // Detect available wallets
  useEffect(() => {
    const detect = () => setProviders(getWalletProviders());

    detect();

    window.addEventListener("ethereum#initialized", detect);

    return () => {
      window.removeEventListener("ethereum#initialized", detect);
    };
  }, []);

  // Wallet account and network listeners
  useEffect(() => {
    if (!walletProvider) return;

    const onAccountsChanged = (accounts) => {
      setWallet(accounts?.[0] || "");
      setWalletError("");
    };

    const onChainChanged = (chainId) => {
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

  const connectWallet = async (selected) => {
    try {
      setWalletError("");
      setWalletMenu(false);

      const accounts = await selected.provider.request({
        method: "eth_requestAccounts",
      });

      if (!accounts || !accounts.length) {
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

      setWallet(accounts[0]);
      setWalletProvider(selected.provider);
      setWalletName(selected.name);
    } catch (error) {
      if (error.code === 4001) {
        setWalletError("Connection request was rejected.");
      } else {
        setWalletError(error.message || "Wallet connection failed.");
      }
    }
  };

  const disconnectWallet = () => {
    setWallet("");
    setWalletProvider(null);
    setWalletName("");
    setWalletError("");
    setWalletMenu(false);
  };

  // Load leaderboard from Cloudflare Pages Function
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

  // Load leaderboard when the app opens
  useEffect(() => {
    loadLeaderboard();
  }, [loadLeaderboard]);

  // Submit final score and finish the run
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
        // Local storage may be unavailable.
      }

      return next;
    });

    // Playing does not require a wallet.
    // Only connected players can submit leaderboard scores.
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
      setLeaderboardError(error.message || "Score submission failed.");
    }
  }, [wallet, loadLeaderboard]);

  // Start game
  const start = useCallback(() => {
    gameRef.current = {
      player: {
        x: 92,
        y: H - 82,
        vy: 0,
        grounded: true,
      },
      obstacles: [],
      coins: [],
      particles: [],
      frame: 0,
      score: 0,
      speed: 4.2,
      spawn: 0,
      coinSpawn: 30,
      ended: false,
      finished: false,
      lastTime: 0,
    };

    setScore(0);
    setStatus("playing");
  }, []);

  // Jump
  const jump = useCallback(() => {
    if (status === "ready" || status === "over") {
      start();
      return;
    }

    const game = gameRef.current;

    if (status === "playing" && game?.player.grounded) {
      game.player.vy = -12.5;
      game.player.grounded = false;
    }
  }, [status, start]);

  // Keyboard controls
  useEffect(() => {
    const onKey = (event) => {
      if (["Space", "ArrowUp", "KeyW"].includes(event.code)) {
        event.preventDefault();

        if (!event.repeat) jump();
      }

      if (event.code === "Enter" && status !== "playing") {
        start();
      }
    };

    window.addEventListener("keydown", onKey);

    return () => window.removeEventListener("keydown", onKey);
  }, [jump, start, status]);

  // Game engine
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    let raf;

    const draw = () => {
      const game = gameRef.current;

      ctx.clearRect(0, 0, W, H);

      // Background
      const bg = ctx.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, "#0b2450");
      bg.addColorStop(1, "#071126");

      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      // Grid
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
      ctx.fillRect(0, H - 42, W, 2);

      if (game && status === "playing" && !game.ended) {
        game.frame++;
        game.speed = Math.min(8.5, 4.2 + game.score / 900);

        game.player.vy += 0.62;
        game.player.y += game.player.vy;

        if (game.player.y >= H - 82) {
          game.player.y = H - 82;
          game.player.vy = 0;
          game.player.grounded = true;
        }

        // Spawn obstacles
        game.spawn--;

        if (game.spawn <= 0) {
          const height = 28 + Math.random() * 28;

          game.obstacles.push({
            x: W + 10,
            y: H - 42 - height,
            w: 24 + Math.random() * 15,
            h: height,
          });

          game.spawn =
            Math.max(48, 92 - game.score / 65) + Math.random() * 35;
        }

        // Spawn coins
        game.coinSpawn--;

        if (game.coinSpawn <= 0) {
          game.coins.push({
            x: W + 10,
            y: H - 115 - Math.random() * 145,
            r: 10,
            spin: Math.random() * 6,
          });

          game.coinSpawn = 48 + Math.random() * 45;
        }

        game.obstacles.forEach((obstacle) => {
          obstacle.x -= game.speed;
        });

        game.coins.forEach((coin) => {
          coin.x -= game.speed;
          coin.spin += 0.12;
        });

        game.obstacles = game.obstacles.filter((o) => o.x + o.w > -5);
        game.coins = game.coins.filter((c) => c.x + c.r > -5);

        const player = game.player;

        // Collision detection
        let collided = false;

        for (const obstacle of game.obstacles) {
          if (
            player.x + PLAYER_W - 7 > obstacle.x &&
            player.x + 7 < obstacle.x + obstacle.w &&
            player.y + PLAYER_H - 5 > obstacle.y
          ) {
            collided = true;
            break;
          }
        }

        if (collided) {
          finishRun();
        } else {
          // Collect coins
          for (const coin of game.coins) {
            if (
              !coin.taken &&
              Math.hypot(
                player.x + PLAYER_W / 2 - coin.x,
                player.y + PLAYER_H / 2 - coin.y
              ) < 27
            ) {
              coin.taken = true;
              game.score += 100;
            }
          }

          game.score += 0.18;

          if (game.frame % 8 === 0) {
            setScore(Math.floor(game.score));
          }
        }
      }

      // Draw coins
      if (game) {
        for (const coin of game.coins) {
          if (coin.taken) continue;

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
      }

      // Draw obstacles
      if (game) {
        for (const obstacle of game.obstacles) {
          ctx.fillStyle = "#ff5578";
          ctx.shadowBlur = 14;
          ctx.shadowColor = "#ff3e70";

          ctx.fillRect(
            obstacle.x,
            obstacle.y,
            obstacle.w,
            obstacle.h
          );

          ctx.shadowBlur = 0;
          ctx.fillStyle = "#ffc0cf";

          ctx.fillRect(
            obstacle.x + 5,
            obstacle.y + 6,
            4,
            obstacle.h - 12
          );
        }
      }

      // Draw player
      const playerY = game?.player.y ?? H - 82;

      ctx.save();
      ctx.shadowBlur = 20;
      ctx.shadowColor = "#4b9dff";
      ctx.fillStyle = "#2f86ff";

      ctx.beginPath();
      ctx.roundRect(92, playerY, PLAYER_W, PLAYER_H, 10);
      ctx.fill();

      ctx.shadowBlur = 0;
      ctx.fillStyle = "#fff";
      ctx.font = "bold 19px Arial";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("B", 109, playerY + 22);

      ctx.restore();

      // Ready / Game over overlay
      if (status !== "playing") {
        ctx.fillStyle = "rgba(3,10,25,.48)";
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
            : "Collect blue tokens. Dodge the red blocks.",
          W / 2,
          204
        );
      }

      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);

    return () => cancelAnimationFrame(raf);
  }, [status, finishRun]);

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
          aria-label="Base Rush game. Tap or press space to jump."
        />

        <div className="controls">
          <span>SPACE / ↑ TO JUMP</span>

          <button
            onClick={status === "playing" ? finishRun : start}
          >
            {status === "playing" ? (
              <>
                <RotateCcw size={16} /> END RUN
              </>
            ) : (
              <>
                <Play size={16} fill="currentColor" />
                {status === "over" ? "PLAY AGAIN" : "START GAME"}
              </>
            )}
          </button>

          <span>COLLECT BLUE TOKENS</span>
        </div>

        <button className="mobile-jump" onClick={jump}>
          <ArrowUp size={18} /> JUMP
        </button>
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
          BASE RUSH <b>0.3.0</b>
        </span>

        <span>
          {wallet
            ? "WALLET CONNECTED · BASE"
            : "NO WALLET NEEDED TO PLAY"}
        </span>
      </footer>
    </main>
  );
}
