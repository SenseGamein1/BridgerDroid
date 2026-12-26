import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { TrayFlyout } from "./components/TrayFlyout";
import "./styles.css";

const isFlyout = window.location.search.includes("view=flyout");

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>{isFlyout ? <TrayFlyout /> : <App />}</React.StrictMode>
);
