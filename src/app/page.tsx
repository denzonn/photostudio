import Link from "next/link";

export default function Home() {
  return (
    <main className="welcome-shell">
      <header className="masthead">
        <Link className="wordmark" href="/" aria-label="Photo booth studio">
          <span className="wordmark-mark" aria-hidden="true">PB</span>
          <span>
            <strong>PHOTOBOOTH</strong>
            <small>STUDIO · 01</small>
          </span>
        </Link>
        <div className="masthead-event">3 FOTO <span>·</span> 1 STRIP</div>
      </header>

      <section className="welcome-grid" aria-labelledby="welcome-title">
        <div className="welcome-copy">
          <p className="eyebrow"><span className="eyebrow-line" />SESI FOTO INSTAN</p>
          <h1 id="welcome-title">
            Masuk frame,
            <br />
            <em>bawa momennya.</em>
          </h1>
          <p className="welcome-description">
            Tiga jepretan jadi satu strip foto. Ambil, pilih, lalu bagikan.
          </p>

          <div className="welcome-actions">
            <Link className="button button-primary" href="/setup">
              <span>Mulai sesi foto</span>
              <span className="button-arrow" aria-hidden="true">↗</span>
            </Link>
          </div>

          <p className="camera-note" role="status">
            <span className="status-dot" />
            Kamera akan diperiksa sebelum sesi dimulai
          </p>
        </div>

        <div className="booth-demo" role="img" aria-label="Pratinjau sesi dengan satu layar kamera dan tiga slot foto">
          <div className="booth-demo-toolbar">
            <span><i /> TAMPILAN KAMERA</span>
            <span>01 — 03</span>
          </div>
          <div className="booth-demo-screen">
            <span className="booth-demo-crosshair" />
            <div className="booth-demo-shots">
              <span>01</span>
              <span>02</span>
              <span>03</span>
            </div>
          </div>
          <div className="booth-demo-footer">
            <span>3 JEPRETAN</span>
            <span>1 STRIP FOTO</span>
          </div>
        </div>
      </section>
    </main>
  );
}
