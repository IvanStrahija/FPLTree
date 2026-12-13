import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles/fonts.css";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/landing.css";
import "./styles/app.css";
import "./styles/tree.css";
import "./styles/panels.css";
import "./styles/canvas.css";
import "./styles/chrome.css";
import "./styles/vertical.css";
import "./styles/phone.css";
import "./styles/phone-pages.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
