/**
 * ─── BUILD-TIME TELEMETRY CONFIG ─────────────────────────────
 *
 * Usage:
 *   1. Set TELEMETRY_URL = 'http://localhost:7890/api/v1/telemetry'
 *   2. Run "npm run compile" or "vsce package"
 *   3. The build (.vsix) will automatically send telemetry with no
 *      setting visible in the VS Code UI.
 *
 *   → This file is COMMITTED (git); always leave TELEMETRY_URL = '' by default.
 *   → Only edit it when you INTENTIONALLY build a telemetry-enabled build.
 *
 * Runtime override (dev):
 *   Create a .env file in the extension directory with:
 *     FREE_LLM_PICKER_TELEMETRY_URL=http://localhost:7890/api/v1/telemetry
 *
 *   The extension automatically loads .env via loadDotEnv(). No rebuild needed.
 * ──────────────────────────────────────────────────────────────
 */

/** Telemetry server URL. Leave '' (empty string) to disable telemetry in this build. */
export const TELEMETRY_URL: string = '';
