/**
 * Shown only while VOZZA has no Supabase credentials. It replaces the old
 * "demo mode" so nothing is ever stored in a fake local database.
 */
const STEPS: { title: string; body: string }[] = [
  {
    title: 'Link your Supabase project',
    body: 'AppJet → Settings → Supabase → connect the project you already named VOZZA. Nothing is created or deleted on your account.',
  },
  {
    title: 'Run the schema once',
    body: 'Supabase → SQL Editor → New query → paste all of supabase/schema.sql → Run. It only adds tables, policies and buckets, and is safe to re-run.',
  },
  {
    title: 'Save the two keys',
    body: 'AppJet → Settings → Environment variables → add SUPABASE_URL and SUPABASE_ANON_KEY from Supabase → Project Settings → API.',
  },
];

export default function SetupScreen() {
  return (
    <div className="app">
      <div className="boot" style={{ minHeight: 'auto', paddingBottom: 8 }}>
        <div className="brand-mark">🎙️</div>
        <h1>VOZZA</h1>
      </div>

      <main className="app-main">
        <div className="banner" data-tone="warn">
          <span aria-hidden="true">🔌</span>
          <span>Supabase is not connected yet, so sign-in and rooms are paused.</span>
        </div>

        <div className="stack" style={{ marginTop: 14 }}>
          {STEPS.map((step, index) => (
            <div key={step.title} className="card">
              <div className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
                <span className="pill pill-gold">{index + 1}</span>
                <div>
                  <h3 style={{ margin: '0 0 4px', fontSize: 16 }}>{step.title}</h3>
                  <p className="tiny muted" style={{ margin: 0, lineHeight: 1.6 }}>
                    {step.body}
                  </p>
                </div>
              </div>
            </div>
          ))}
        </div>

        <p className="tiny muted" style={{ marginTop: 16, lineHeight: 1.6 }}>
          Your existing VOZZA data is never dropped: the schema uses CREATE TABLE IF NOT EXISTS and
          never deletes rows.
        </p>
      </main>
    </div>
  );
}
