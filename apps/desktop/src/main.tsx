import React from "react";
import ReactDOM from "react-dom/client";
import { Desktop } from "./shell/Desktop";
import "./styles.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode><Desktop /></React.StrictMode>,
);
