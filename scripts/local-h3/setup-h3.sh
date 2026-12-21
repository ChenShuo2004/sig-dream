#!/usr/bin/env bash
# OpenTV Local MiniMax H3 Setup Script (macOS & Linux)
#
# Idempotently installs or reuses a local MiniMax H3 video runtime
# (FreeVideo, ComfyUI, or h3.c) and auto-registers it in OpenTV's config.
#
# Upstream license notes:
# - FlashML-org/FreeVideo: Apache-2.0 (https://github.com/FlashML-org/FreeVideo)
# - MiniMax-H3 weights: subject to upstream MiniMax model license
# - antirez/h3.c: open-source C inference engine (https://github.com/antirez/h3.c)

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MIRROR="default"
ENGINE="auto"
INSTALL_DIR="${HOME}/.opentv/local-h3"
PORT="8188"
OFFLINE_DIR=""
BUILD_ONLY=0
H3C_REV=8974cc055ea9c02fcd14cc27dfda3e1027c05153

usage() {
  cat <<'EOF'
Usage: bash scripts/local-h3/setup-h3.sh [options]

Options:
  --mirror <default|cn>        Use hf-mirror.com + domestic download hints when set to cn
  --engine <auto|freevideo|h3c|comfyui>
                               Target local inference engine (default: auto)
  --dir, --install-dir <path>  Install directory (default: ~/.opentv/local-h3)
  --build-only                 Compile h3.c without downloading weights or registering
  --port <port>                HTTP port for FreeVideo / ComfyUI (default: 8188)
  --offline-dir <path>         Path to pre-downloaded MiniMax H3 weights directory
  -h, --help                   Show this help
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --mirror)
      MIRROR="${2:-default}"
      shift 2
      ;;
    --engine)
      ENGINE="${2:-auto}"
      shift 2
      ;;
    --dir|--install-dir)
      INSTALL_DIR="${2:-$INSTALL_DIR}"
      shift 2
      ;;
    --build-only)
      BUILD_ONLY=1
      shift
      ;;
    --port)
      PORT="${2:-8188}"
      shift 2
      ;;
    --offline-dir)
      OFFLINE_DIR="${2:-}"
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "[setup-h3] Unknown argument: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

log() {
  printf '[setup-h3] %s\n' "$*"
}

if [[ "$MIRROR" == "cn" ]]; then
  export HF_ENDPOINT="https://hf-mirror.com"
  log "Domestic mirror enabled: HF_ENDPOINT=${HF_ENDPOINT}"
  log "Tip (CN): FreeVideo also supports ModelScope (https://modelscope.cn) and Quark offline weight packs via --offline-dir <path>."
fi

mkdir -p "$INSTALL_DIR"

# 1. Run doctor-h3.mjs first to inspect hardware and existing services
if ! command -v node >/dev/null 2>&1; then
  echo "[setup-h3] Source setup requires Node.js v22.19+. Please install Node.js and retry." >&2
  exit 1
fi

DOCTOR_JSON="$(node "$SCRIPT_DIR/doctor-h3.mjs" --json --port "$PORT" --install-dir "$INSTALL_DIR")"
node "$SCRIPT_DIR/doctor-h3.mjs" --port "$PORT" --install-dir "$INSTALL_DIR"

# Parse key fields from doctor JSON via Node stdlib
read_doctor_field() {
  node -e 'const d = JSON.parse(process.argv[1]);
    d.h3c = d.services.find(s => s.engine === "h3c");
    const value = process.argv[2].split(".").reduce((obj, key) => obj?.[key], d);
    process.stdout.write(String(value ?? ""));' "$DOCTOR_JSON" "$1"
}

ACTIVE_ENDPOINT="$(read_doctor_field "activeEndpoint")"
ACTIVE_ENGINE="$(read_doctor_field "activeEngine")"
RECOMMENDED_ENGINE="$(read_doctor_field "recommendedEngine")"
PLATFORM="$(uname -s)"
ARCH="$(uname -m)"

# 2. Reuse already-running local service immediately without redundant downloads
if [[ "$BUILD_ONLY" == 1 ]]; then
  ENGINE=h3c
elif [[ -n "$ACTIVE_ENDPOINT" && -n "$ACTIVE_ENGINE" && -z "$OFFLINE_DIR" ]]; then
  if [[ "$ENGINE" == "auto" || "$ENGINE" == "$ACTIVE_ENGINE" ]]; then
    log "Detected running ${ACTIVE_ENGINE} service at ${ACTIVE_ENDPOINT} — reusing without re-downloading."
    if [[ "$ACTIVE_ENGINE" == "h3c" ]]; then
      H3C_BIN="$(node -e 'const d = JSON.parse(process.argv[1]); const s = d.services.find(x => x.engine === "h3c"); if (s?.binaryPath) process.stdout.write(s.binaryPath);' "$DOCTOR_JSON")"
      H3C_MODEL_DIR="${ACTIVE_ENDPOINT#h3c://}"
      "$H3C_BIN" --info -d "$H3C_MODEL_DIR"
      node "$SCRIPT_DIR/register-h3.mjs" \
        --base-url "$ACTIVE_ENDPOINT" \
        --engine h3c \
        --h3c-bin "$H3C_BIN" \
        --h3c-model-dir "$H3C_MODEL_DIR"
    else
      node "$SCRIPT_DIR/register-h3.mjs" \
        --base-url "$ACTIVE_ENDPOINT" \
        --engine "$ACTIVE_ENGINE"
    fi
    log "OpenDesign TV is now connected to your running local MiniMax H3 service!"
    exit 0
  fi
fi

# 3. Resolve target engine
if [[ "$ENGINE" == "auto" ]]; then
  if [[ "$RECOMMENDED_ENGINE" == "h3c" || "$RECOMMENDED_ENGINE" == "comfyui" || "$RECOMMENDED_ENGINE" == "freevideo" ]]; then
    ENGINE="$RECOMMENDED_ENGINE"
  else
    ENGINE="freevideo"
  fi
fi

log "Selected local engine: ${ENGINE} (platform: ${PLATFORM}/${ARCH}, dir: ${INSTALL_DIR})"

# 4A. ComfyUI reuse path
if [[ "$ENGINE" == "comfyui" ]]; then
  log "Configuring OpenDesign TV to connect to ComfyUI at http://127.0.0.1:${PORT}."
  log "Make sure your ComfyUI instance has MiniMax H3 nodes installed and is started on port ${PORT}."
  node "$SCRIPT_DIR/register-h3.mjs" --base-url "http://127.0.0.1:${PORT}" --engine comfyui
  log "Done! Start ComfyUI (or run: bash scripts/local-h3/start-h3.sh --engine comfyui)."
  exit 0
fi

# 4B. h3.c pure-C engine (Apple Silicon & Linux)
if [[ "$ENGINE" == "h3c" ]]; then
  H3C_DIR="${INSTALL_DIR}/h3.c"
  MODEL_DIR="${INSTALL_DIR}/models/MiniMax-H3"

  if [[ "$BUILD_ONLY" == 0 ]]; then
    if [[ -z "$OFFLINE_DIR" && "$(read_doctor_field h3c.lowDisk)" == true ]]; then
      log "磁盘空间不足：可用 $(read_doctor_field hardware.freeDiskGb) GB，已缓存 $(read_doctor_field h3c.cachedGb) GB。FL2VA 权重约 135 GB，请预留 140 GB（含缓存）后重试。"
      log '已有完整权重？请替换外接盘名称后执行：bash scripts/local-h3/setup-h3.sh --engine h3c --offline-dir "/Volumes/SSD/MiniMax-H3"'
      exit 20
    fi
  fi

  if [[ "$PLATFORM" == Darwin ]] && { ! clang -x objective-c -fobjc-arc -fsyntax-only "$SCRIPT_DIR/h3-compat.h" ||
      [[ "$(sw_vers -productVersion | cut -d. -f1)" -lt 15 ]]; }; then
    log "无法使用 Metal SDK。需要 macOS 15 或更新系统及对应 SDK，请更新 Xcode Command Line Tools，检查 xcode-select -p 后重试。"
    exit 21
  fi

  log "Preparing antirez/h3.c at ${H3C_REV}..."
  if [[ ! -d "$H3C_DIR/.git" ]]; then
    mkdir -p "$H3C_DIR"
    git -C "$H3C_DIR" init -q
  fi
  if git -C "$H3C_DIR" rev-parse --verify -q HEAD >/dev/null && ! git -C "$H3C_DIR" diff --quiet HEAD --; then
    log "h3.c 源码有本地改动，请备份并移走 ${H3C_DIR} 后重试。"
    exit 1
  fi
  if ! git -C "$H3C_DIR" cat-file -e "${H3C_REV}^{commit}" 2>/dev/null; then
    git -C "$H3C_DIR" fetch --depth 1 https://github.com/antirez/h3.c.git "$H3C_REV"
  fi
  git -C "$H3C_DIR" checkout --detach "$H3C_REV"

  H3C_BIN="${H3C_DIR}/h3"
  log "Compiling h3.c..."
  if ! CPATH="$SCRIPT_DIR${CPATH:+:$CPATH}" make -B -C "$H3C_DIR" -j2 h3 \
      'OBJCFLAGS=$(CFLAGS) -fobjc-arc -include h3-compat.h' || ! "$H3C_BIN" --help >/dev/null 2>&1; then
    log "h3.c 编译或启动检查失败。请检查上方日志，并更新 Xcode Command Line Tools 后重试。"
    exit 22
  fi
  log "Compiled h3.c successfully: ${H3C_BIN}"

  if [[ "$BUILD_ONLY" == 1 ]]; then
    exit 0
  fi
  MODEL_DIR="$(node "$SCRIPT_DIR/prepare-weights.ts" "$INSTALL_DIR" "$MIRROR" "$OFFLINE_DIR")"
  "$H3C_BIN" --info -d "$MODEL_DIR"
  node "$SCRIPT_DIR/register-h3.mjs" \
    --base-url "h3c://${MODEL_DIR}" \
    --engine h3c \
    --h3c-bin "$H3C_BIN" \
    --h3c-model-dir "$MODEL_DIR"

  log "h3.c setup complete and registered in OpenDesign TV!"
  exit 0
fi

# 4C. macOS default -> pure headless Metal h3.c (never install third-party GUI wrapper apps)
if [[ "$PLATFORM" == "Darwin" ]]; then
  log "On macOS Apple Silicon, OpenDesign TV uses pure headless Metal h3.c (no third-party GUI app required)."
  exec bash "$SCRIPT_DIR/setup-h3.sh" --engine h3c --mirror "$MIRROR" --dir "$INSTALL_DIR" --port "$PORT" ${OFFLINE_DIR:+--offline-dir "$OFFLINE_DIR"}
fi

log "Start FreeVideo or ComfyUI first, then rescan Local H3 in OpenDesign TV."
exit 1
