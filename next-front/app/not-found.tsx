"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

export default function NotFound() {
  const [pathname, setPathname] = useState("Loading address…");
  useEffect(() => { setPathname(window.location.pathname || "/"); }, []);
  return <main className="shell"><svg className="waves" viewBox="0 0 1440 440" preserveAspectRatio="none" aria-hidden="true"><path className="wave" d="M0 150 C240 70 350 260 600 175 S980 55 1200 145 S1370 190 1440 125 V440 H0Z" fill="#7188ff" fillOpacity=".28"/><path className="wave" d="M0 220 C190 145 390 310 650 220 S1030 130 1220 215 S1370 260 1440 190 V440 H0Z" fill="#a17bff" fillOpacity=".2"/><path className="wave" d="M0 285 C260 210 430 365 700 280 S1050 205 1260 285 S1390 320 1440 275 V440 H0Z" fill="#263a86" fillOpacity=".2"/></svg><section className="panel"><div className="brand"><span className="brand-mark">ϟ</span> SparkOS</div><div className="hero-code" aria-label="404">404</div><h1>This page is off the map.</h1><p className="description">SparkOS couldn't find the page you requested. The address may be incorrect, the page may have moved, or it may no longer exist. Your device and account are not the problem.</p><code className="path">{pathname}</code><div className="actions"><Link className="action primary" href="/">Return to SparkOS</Link><button className="action" onClick={() => { if (window.history.length > 1) window.history.back(); else window.location.assign("/"); }}>Go back</button></div><p className="foot">HTTP 404 · Page not found</p></section></main>;
}
