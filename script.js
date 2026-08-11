"use strict";

const STORAGE_KEY = "scan-and-pop-history-v1";
const DUPLICATE_WINDOW_MS = 5000;
const MAX_HISTORY = 100;

const titleScreen = document.getElementById("titleScreen");
const confettiCanvas = document.getElementById("confettiCanvas");
const app = document.getElementById("app");
const enterBtn = document.getElementById("enterBtn");
const startBtn = document.getElementById("startBtn");
const stopBtn = document.getElementById("stopBtn");
const clearBtn = document.getElementById("clearBtn");
const scanner = document.getElementById("scanner");
const cameraPlaceholder = document.getElementById("cameraPlaceholder");
const status = document.getElementById("status");
const resultsList = document.getElementById("results-list");
const countBadge = document.getElementById("countBadge");

let scanning = false;
let quaggaReady = false;
let audioContext = null;
let scanHistory = loadHistory();
const recentlyScanned = new Map();

function startConfetti() {
    const context = confettiCanvas.getContext("2d");
    const colors = ["#ff4f9a", "#29d8e8", "#24204a", "#ffffff"];
    const particles = Array.from({ length: 20 }, (_, index) => ({
        x: ((index * 73) % 100) / 100,
        y: ((index * 41) % 100) / 100,
        size: 5 + (index % 4) * 2,
        speed: 0.00012 + (index % 5) * 0.000025,
        spin: index * 0.7
    }));
    let width = 0;
    let height = 0;
    let lastTime = performance.now();

    const resize = () => {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        width = window.innerWidth;
        height = window.innerHeight;
        confettiCanvas.width = Math.round(width * dpr);
        confettiCanvas.height = Math.round(height * dpr);
        confettiCanvas.style.width = `${width}px`;
        confettiCanvas.style.height = `${height}px`;
        context.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const draw = (time) => {
        const delta = Math.min(time - lastTime, 40);
        lastTime = time;
        context.clearRect(0, 0, width, height);

        particles.forEach((particle, index) => {
            particle.y += particle.speed * delta;
            particle.spin += 0.0015 * delta;
            if (particle.y > 1.05) particle.y = -0.05;

            context.save();
            context.translate(particle.x * width, particle.y * height);
            context.rotate(particle.spin);
            context.fillStyle = colors[index % colors.length];
            context.strokeStyle = "#24204a";
            context.lineWidth = 2;

            if (index % 2 === 0) {
                context.fillRect(-particle.size / 2, -particle.size / 2, particle.size, particle.size);
                context.strokeRect(-particle.size / 2, -particle.size / 2, particle.size, particle.size);
            } else {
                context.beginPath();
                context.arc(0, 0, particle.size / 2, 0, Math.PI * 2);
                context.fill();
                context.stroke();
            }
            context.restore();
        });

        if (!titleScreen.hidden) requestAnimationFrame(draw);
    };

    resize();
    window.addEventListener("resize", resize);
    requestAnimationFrame(draw);
}

function bindTap(element, handler) {
    if (!element) return;

    const press = (event) => {
        event.preventDefault();
        element.classList.add("is-pressed");
        if (navigator.vibrate) navigator.vibrate(15);
        unlockAudio();
        handler(event);
    };

    const release = () => element.classList.remove("is-pressed");

    element.addEventListener("pointerdown", press);
    element.addEventListener("pointerup", release);
    element.addEventListener("pointercancel", release);
    element.addEventListener("pointerleave", release);
    element.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") press(event);
    });
    element.addEventListener("keyup", release);
}

function unlockAudio() {
    if (!window.AudioContext && !window.webkitAudioContext) return;

    if (!audioContext) {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        audioContext = new AudioContextClass();
    }

    if (audioContext.state === "suspended") {
        audioContext.resume().catch(() => {});
    }
}

async function playSuccessSound() {
    unlockAudio();
    if (!audioContext) return;

    if (audioContext.state === "suspended") {
        await audioContext.resume().catch(() => {});
    }
    if (audioContext.state !== "running") return;

    const now = audioContext.currentTime + 0.01;
    const playTone = (frequency, start, duration, volume) => {
        const oscillator = audioContext.createOscillator();
        const gain = audioContext.createGain();
        const end = start + duration;

        oscillator.type = "square";
        oscillator.frequency.setValueAtTime(frequency, start);
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(volume, start + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, end);
        oscillator.connect(gain);
        gain.connect(audioContext.destination);
        oscillator.start(start);
        oscillator.stop(end + 0.01);
    };

    playTone(880, now, 0.07, 0.24);
    playTone(1320, now + 0.075, 0.11, 0.28);
}

function revealApp() {
    if (titleScreen.classList.contains("is-leaving")) return;

    titleScreen.classList.add("is-leaving");
    app.classList.add("is-visible");
    app.setAttribute("aria-hidden", "false");

    window.setTimeout(() => {
        titleScreen.hidden = true;
        startScanning();
    }, 220);
}

function setStatus(message, state) {
    status.textContent = message;
    status.className = `status ${state}`;
}

function startScanning() {
    if (scanning || quaggaReady) return;

    if (!window.Quagga) {
        setStatus("ライブラリを読み込めませんでした。ページを再読み込みしてください。", "error");
        return;
    }

    setStatus("カメラを準備中です...", "scanning");
    startBtn.hidden = true;
    stopBtn.hidden = false;
    quaggaReady = true;

    window.Quagga.init(
        {
            inputStream: {
                name: "Live",
                type: "LiveStream",
                target: scanner,
                constraints: {
                    facingMode: { ideal: "environment" },
                    width: { min: 640, ideal: 1280 },
                    height: { min: 480, ideal: 720 },
                    aspectRatio: { ideal: 1.5 }
                },
                area: {
                    top: "15%",
                    right: "8%",
                    left: "8%",
                    bottom: "15%"
                }
            },
            decoder: {
                readers: [
                    "ean_reader",
                    "ean_8_reader",
                    "code_128_reader",
                    "code_39_reader",
                    "upc_reader",
                    "upc_e_reader"
                ]
            },
            locator: {
                patchSize: "medium",
                halfSample: true
            },
            locate: true,
            numOfWorkers: Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)),
            frequency: 10
        },
        (error) => {
            quaggaReady = false;

            if (error) {
                startBtn.hidden = false;
                stopBtn.hidden = true;
                setStatus("カメラを開けませんでした。アクセス許可を確認してください。", "error");
                return;
            }

            window.Quagga.start();
            scanning = true;
            cameraPlaceholder.hidden = true;
            setStatus("スキャン中！ バーコードを黄色い枠へ", "success");
        }
    );
}

function stopScanning() {
    if (window.Quagga && (scanning || quaggaReady)) {
        window.Quagga.stop();
    }

    scanning = false;
    quaggaReady = false;
    startBtn.hidden = false;
    stopBtn.hidden = true;
    cameraPlaceholder.hidden = false;
    setStatus("ひと休み中。カメラONで再開できます。", "ready");
}

function onBarcodeDetected(result) {
    const codeResult = result && result.codeResult;
    if (!codeResult || !codeResult.code) return;

    const code = String(codeResult.code);
    const format = String(codeResult.format || "unknown");
    const now = Date.now();

    if (recentlyScanned.has(code) && now - recentlyScanned.get(code) < DUPLICATE_WINDOW_MS) {
        return;
    }

    recentlyScanned.set(code, now);
    scanHistory.unshift({ code, format, timestamp: now });
    scanHistory = scanHistory.slice(0, MAX_HISTORY);
    saveHistory();
    renderHistory();
    setStatus(`GET! 「${code}」を読み取りました`, "success");
    playSuccessSound();
    if (navigator.vibrate) navigator.vibrate([18, 45, 18]);
}

function createResultItem(entry) {
    const item = document.createElement("article");
    const valueWrap = document.createElement("div");
    const value = document.createElement("div");
    const format = document.createElement("div");
    const timestamp = document.createElement("time");

    item.className = "result-item";
    value.className = "barcode-value";
    format.className = "barcode-format";
    timestamp.className = "timestamp";

    value.textContent = entry.code;
    format.textContent = formatLabel(entry.format);
    timestamp.dateTime = new Date(entry.timestamp).toISOString();
    timestamp.textContent = new Date(entry.timestamp).toLocaleTimeString("ja-JP", {
        hour: "2-digit",
        minute: "2-digit"
    });

    valueWrap.append(value, format);
    item.append(valueWrap, timestamp);
    return item;
}

function renderHistory() {
    resultsList.replaceChildren();
    countBadge.textContent = `GET ${scanHistory.length}`;

    if (scanHistory.length === 0) {
        const empty = document.createElement("p");
        empty.className = "empty-message";
        empty.append("まだ空っぽ。", document.createElement("br"), "最初のバーコードを見つけよう！");
        resultsList.append(empty);
        return;
    }

    const fragment = document.createDocumentFragment();
    scanHistory.forEach((entry) => fragment.append(createResultItem(entry)));
    resultsList.append(fragment);
}

function formatLabel(format) {
    const labels = {
        ean_13: "EAN-13",
        ean_8: "EAN-8",
        code_128: "CODE 128",
        code_39: "CODE 39",
        upc_a: "UPC-A",
        upc_e: "UPC-E"
    };
    return labels[format] || format.toUpperCase();
}

function clearResults() {
    scanHistory = [];
    recentlyScanned.clear();
    saveHistory();
    renderHistory();
    setStatus("コレクションを空っぽにしました。", "ready");
}

function loadHistory() {
    try {
        const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
        if (!Array.isArray(stored)) return [];

        return stored
            .filter((entry) => (
                entry
                && typeof entry.code === "string"
                && typeof entry.format === "string"
                && Number.isFinite(entry.timestamp)
            ))
            .slice(0, MAX_HISTORY);
    } catch {
        return [];
    }
}

function saveHistory() {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(scanHistory));
    } catch {
        setStatus("履歴はこの画面だけで保持します。", "ready");
    }
}

bindTap(enterBtn, revealApp);
bindTap(confettiCanvas, revealApp);
bindTap(startBtn, startScanning);
bindTap(stopBtn, stopScanning);
bindTap(clearBtn, clearResults);
renderHistory();
startConfetti();

window.Quagga?.onDetected(onBarcodeDetected);

document.addEventListener("touchmove", (event) => {
    if (event.target.closest("[data-scrollable]")) return;
    event.preventDefault();
}, { passive: false });

let lastTouchEnd = 0;
document.addEventListener("touchend", (event) => {
    const now = Date.now();
    if (now - lastTouchEnd <= 300) event.preventDefault();
    lastTouchEnd = now;
}, { passive: false });

document.addEventListener("dblclick", (event) => event.preventDefault());
document.addEventListener("contextmenu", (event) => event.preventDefault());
document.addEventListener("selectstart", (event) => event.preventDefault());
document.addEventListener("dragstart", (event) => event.preventDefault());

window.addEventListener("pagehide", stopScanning);
