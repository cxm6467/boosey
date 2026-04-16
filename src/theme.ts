import chalk from "chalk";

/**
 * Color modes:
 *   full        — standard ANSI colors (default)
 *   deuteranopia — red/green blind (uses blue/yellow/orange palette)
 *   protanopia   — red blind (same safe palette as deuteranopia)
 *   monochrome   — bold/dim only, no color
 *   none         — plain text (respects NO_COLOR env standard)
 */
export type ColorMode = "full" | "deuteranopia" | "protanopia" | "monochrome" | "none";

function detectMode(): ColorMode {
  if (process.env.NO_COLOR) return "none";
  const raw = (process.env.COLOR_MODE ?? "").toLowerCase();
  const valid: ColorMode[] = ["full", "deuteranopia", "protanopia", "monochrome", "none"];
  if (valid.includes(raw as ColorMode)) return raw as ColorMode;
  return "full";
}

export const MODE: ColorMode = detectMode();

// ── Semantic color tokens ──────────────────────────────────────────────────

function make() {
  switch (MODE) {
    case "none":
      return {
        info:    (s: string) => s,
        success: (s: string) => s,
        warn:    (s: string) => s,
        error:   (s: string) => s,
        muted:   (s: string) => s,
        accent:  (s: string) => s,
        cost:    (s: string) => s,
        label:   (s: string) => s,
        bold:    (s: string) => s,
      };

    case "monochrome":
      return {
        info:    (s: string) => chalk.bold(s),
        success: (s: string) => chalk.bold(s),
        warn:    (s: string) => chalk.bold(s),
        error:   (s: string) => chalk.bold.underline(s),
        muted:   (s: string) => chalk.dim(s),
        accent:  (s: string) => chalk.underline(s),
        cost:    (s: string) => chalk.dim(s),
        label:   (s: string) => chalk.bold(s),
        bold:    (s: string) => chalk.bold(s),
      };

    // Deuteranopia + protanopia share the same safe palette:
    // blue (info), yellow (warn/success), magenta (error), cyan (accent)
    case "deuteranopia":
    case "protanopia":
      return {
        info:    (s: string) => chalk.blue(s),
        success: (s: string) => chalk.yellow(s),
        warn:    (s: string) => chalk.yellow.bold(s),
        error:   (s: string) => chalk.magenta.bold(s),
        muted:   (s: string) => chalk.dim(s),
        accent:  (s: string) => chalk.cyan(s),
        cost:    (s: string) => chalk.cyan.dim(s),
        label:   (s: string) => chalk.blue.bold(s),
        bold:    (s: string) => chalk.bold(s),
      };

    default: // full
      return {
        info:    (s: string) => chalk.cyan(s),
        success: (s: string) => chalk.green(s),
        warn:    (s: string) => chalk.yellow(s),
        error:   (s: string) => chalk.red.bold(s),
        muted:   (s: string) => chalk.dim(s),
        accent:  (s: string) => chalk.magenta(s),
        cost:    (s: string) => chalk.green.dim(s),
        label:   (s: string) => chalk.cyan.bold(s),
        bold:    (s: string) => chalk.bold(s),
      };
  }
}

export const t = make();

// ── Structured logger ──────────────────────────────────────────────────────

const ts = () => t.muted(new Date().toISOString().slice(11, 23));

export const log = {
  info:    (...a: unknown[]) => console.log(ts(), t.info("[info]"),    ...a),
  success: (...a: unknown[]) => console.log(ts(), t.success("[ok]"),   ...a),
  warn:    (...a: unknown[]) => console.warn(ts(), t.warn("[warn]"),   ...a),
  error:   (...a: unknown[]) => console.error(ts(), t.error("[error]"), ...a),
  muted:   (...a: unknown[]) => console.log(ts(), t.muted("[...]"),    ...a),
};
