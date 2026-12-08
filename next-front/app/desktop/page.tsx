import Link from "next/link";
export default function DesktopRoute() {
  return <main className="shell"><section className="panel"><div className="brand"><span className="brand-mark">ϟ</span> SparkOS</div><p className="eyebrow">Route migration in progress</p><h1>The desktop stays where it is—for now.</h1><p className="description">This Next.js route is a safe placeholder while we prepare the desktop handoff. The current Vite/React desktop remains the production runtime; this scaffold does not redirect users or change authentication, storage, or Supabase.</p><div className="actions"><Link className="action primary" href="/">Back to Next.js home</Link></div><p className="foot">Desktop integration will be enabled after route and deployment tests.</p></section></main>;
}
