"use client";

import Link from "next/link";

export default function Error({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <main className="shell"><section className="panel"><div className="brand"><span className="brand-mark">ϟ</span> SparkOS</div><div className="hero-code" aria-label="500">500</div><h1>Something interrupted this page.</h1><p className="description">SparkOS ran into an unexpected application error. This doesn't necessarily mean your account or saved data is affected. You can retry the page or return to the home screen.</p><div className="actions"><button className="action primary" onClick={reset}>Try again</button><Link className="action" href="/">Return home</Link></div><p className="foot">Application error · Please retry in a moment</p></section></main>;
}
