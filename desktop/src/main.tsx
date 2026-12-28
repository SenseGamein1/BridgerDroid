import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { TrayFlyout } from "./components/TrayFlyout";
import { PipWindow } from "./components/PipWindow";
import "./styles/bridger-m3.css";
import "./styles.css";

const qs = window.location.search;
const RootView = qs.includes("view=flyout")
  ? TrayFlyout
  : qs.includes("view=pip")
  ? PipWindow
  : App;

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <RootView />
  </React.StrictMode>
);
