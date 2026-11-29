// Thème « Graphite » (v3) : les couleurs viennent des variables HSL de src/index.css.
// Le format `hsl(var(--x) / <alpha-value>)` permet les opacités (bg-success/15, border-primary/40…).
import animate from "tailwindcss-animate";

const token = (name) => `hsl(var(--${name}) / <alpha-value>)`;

/** @type {import('tailwindcss').Config} */
export default {
  // Le thème choisi dans Paramètres pose data-theme sur <html> ; sans choix, le système décide.
  darkMode: ["selector", '[data-theme="dark"]'],
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        border: token("border"),
        input: token("input"),
        ring: token("primary"),
        background: token("background"),
        foreground: token("foreground"),
        sidebar: token("sidebar"),
        muted: { DEFAULT: token("muted"), foreground: token("muted-foreground") },
        primary: { DEFAULT: token("primary"), foreground: token("primary-foreground") },
        destructive: { DEFAULT: token("destructive"), foreground: token("destructive-foreground") },
        card: { DEFAULT: token("card"), foreground: token("card-foreground") },
        success: { DEFAULT: token("success"), foreground: token("success-foreground") },
        warning: { DEFAULT: token("warning"), foreground: token("warning-foreground") },
      },
      fontFamily: {
        sans: ["Inter", "InterVariable", "system-ui", "-apple-system", "Segoe UI", "Roboto", "sans-serif"],
        mono: ["JetBrains Mono", "ui-monospace", "SFMono-Regular", "Menlo", "Consolas", "monospace"],
      },
      borderRadius: {
        sm: "6px",
        md: "8px",
        lg: "12px",
        xl: "16px",
      },
      boxShadow: {
        sm: "0 1px 2px 0 rgb(0 0 0 / 0.12)",
        md: "0 4px 12px -2px rgb(0 0 0 / 0.18)",
        lg: "0 12px 32px -8px rgb(0 0 0 / 0.35)",
      },
      letterSpacing: {
        tightish: "-0.02em",
      },
    },
  },
  plugins: [animate],
};
