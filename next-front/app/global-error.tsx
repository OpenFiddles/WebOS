"use client";

import Link from "next/link";
import "./globals.css";

export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <html lang="en"><body><main className="shell"><section className="panel"><div className="brand"><span className="brand-mark">ϟ</span> SparkOS</div><div className="hero-code" aria-label="500">500</div><h1>SparkOS couldn't load this experience.</h1><p className="description">A critical application error interrupted the page. Try again, or return to the SparkOS home screen.</p><div className="actions"><button className="action primary" onClick={reset}>Try again</button><Link className="action" href="/">Return home</Link></div><p className="foot">Global application error</p></section></main></body></html>;
}
