import "./styles.css";
import { registerSW } from "virtual:pwa-register";
import { startApp } from "./ui/app";

const root = document.getElementById("app");
if (root) {
  startApp(root).catch((err) => {
    console.error(err);
    root.textContent = "Symmetry Duel could not start. Your browser may block storage (private mode?).";
  });
}

// Service worker for offline use (production builds only).
if (import.meta.env.PROD) registerSW({ immediate: true });
