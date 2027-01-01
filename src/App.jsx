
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
} from "lucide-react";

const W = 720;
const H = 420;
const PLAYER_W = 34;
const PLAYER_H = 42;

const BASE_CHAIN_ID = "0x2105";
const CONTRACT_ADDRESS =
  "0xeA369f02039412D0178EB21f048FAadf0Df5C514";

const CONTRACT_ABI = [
  "function checkIn() external",
  "function canCheckIn(address player) external view returns (bool)",
  "function lastCheckIn(address player) external view returns (uint256)",
  "function CHECK_IN_INTERVAL() external view returns (uint256)",
  "event DailyCheckIn(address indexed player, uint256 timestamp)",
];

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
  const [checkInLoading, setCheckInLoading] = useState(false);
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

  // Countdown clock
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Refresh wallet check-in status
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
      walletProvider.removeListener?.(
        "accountsChanged",
        onAccountsChanged
      );
      walletProvider.removeListener?.("chainChanged", onChainChanged);
    };
  }, [walletProvider]);

  // Load onchain status after wallet connection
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

  // Leaderboard API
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

  // Save final score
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

  // Start the actual game
  const startGame = useCallback(() => {
    gameRef.current = {
      player: {
        x: 92,
        y: H - 82,
        vy: 0,
        grounded: true,
        jumps: 0,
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

  // Check-in transaction before starting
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
        setCheckInLoading(true);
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
          "Your daily check-in is already active. Starting game..."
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
      setCheckInLoading(false);
    }
  }, [
    status,
    wallet,
    walletProvider,
    refreshCheckInStatus,
    startGame,
  ]);

  // DOUBLE JUMP
  const jump = useCallback(() => {
    if (status === "ready" || status === "over") {
      handleStart();
      return;
    }

    const game = gameRef.current;

    if (!game || status !== "playing") return;

    // Maximum two jumps before landing
    if (game.player.jumps < 2) {
      if (game.player.jumps === 0) {
        // First jump
        game.player.vy = -12.5;
      } else {
        // Second jump in the air
        game.player.vy = -11.5;
      }

      game.player.grounded = false;
      game.player.jumps++;
    }
  }, [status, handleStart]);

  // Keyboard controls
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

          // Reset double jump after landing
          game.player.jumps = 0;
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
            Math.max(48, 92 - game.score / 65) +
            Math.random() * 35;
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

        game.obstacles = game.obstacles.filter(
          (o) => o.x + o.w > -5
        );

        game.coins = game.coins.filter(
          (c) => c.x + c.r > -5
        );

        const player = game.player;

        // Collision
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

  // Calculate remaining cooldown
  const remainingSeconds =
    checkInInfo?.nextCheckInAt
      ? Math.max(
          0,
          Math.ceil((checkInInfo.nextCheckInAt - now) / 1000)
        )
      : 0;

  const canStartWithoutTransaction =
    checkInInfo && !checkInInfo.canCheckIn && remainingSeconds > 0;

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

      {/* Daily check-in panel */}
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
          aria-label="Base Rush game. Tap or press space to jump."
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
          BASE RUSH <b>0.4.0</b>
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
