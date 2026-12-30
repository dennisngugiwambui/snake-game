// Shared by the error pages. The snake is drawn here, so there is no image to load or fail.

const EYES = {
  // wide-eyed and searching
  lost: <g className="eyes"><circle cx="171" cy="62" r="9" fill="#fff" /><circle cx="195" cy="62" r="9" fill="#fff" /><g className="pupils" fill="#0b0f1a"><circle cx="171" cy="62" r="4" /><circle cx="195" cy="62" r="4" /></g></g>,
  // narrowed: not letting you in
  stern: <g className="eyes"><circle cx="171" cy="64" r="8" fill="#fff" /><circle cx="195" cy="64" r="8" fill="#fff" /><circle cx="171" cy="66" r="3.5" fill="#0b0f1a" /><circle cx="195" cy="66" r="3.5" fill="#0b0f1a" /><path d="M160 52l20 7M206 52l-20 7" stroke="#04251a" strokeWidth="4" strokeLinecap="round" /></g>,
  // knocked out
  dizzy: <g stroke="#04251a" strokeWidth="4" strokeLinecap="round"><path d="M165 56l12 12M177 56l-12 12M189 56l12 12M201 56l-12 12" /></g>,
};

function Extra({ mood }) {
  if (mood === 'lost') return <g className="float" fill="#fbbf24" fontWeight="800" fontFamily="inherit"><text x="222" y="42" fontSize="34">?</text><text x="138" y="30" fontSize="22">?</text></g>;
  if (mood === 'stern') return <g className="float"><path d="M226 34v-8a11 11 0 0 1 22 0v8" fill="none" stroke="#fbbf24" strokeWidth="5" /><rect x="219" y="32" width="36" height="28" rx="6" fill="#fbbf24" /><circle cx="237" cy="44" r="4" fill="#2a1a02" /><path d="M237 46v7" stroke="#2a1a02" strokeWidth="3" /></g>;
  return <g className="orbit" fill="#fbbf24">{[[160, 24], [196, 14], [224, 34]].map(([x, y]) => <path key={x} transform={`translate(${x} ${y})`} d="M0-8L2-2 8 0 2 2 0 8-2 2-8 0-2-2Z" />)}</g>;
}

export default function ErrorScreen({ code, title, text, mood = 'lost', children }) {
  return (
    <main className="oops">
      <div className="oops-card">
        <svg className={`snake ${mood}`} viewBox="0 0 280 180" role="img" aria-label="A cartoon snake">
          <ellipse className="shadow" cx="140" cy="164" rx="100" ry="9" fill="#000" opacity=".35" />
          <path className="body" d="M42 148C64 118 92 168 122 146S158 108 134 100 112 70 150 68h30" fill="none" stroke="#22c58b" strokeWidth="26" strokeLinecap="round" strokeLinejoin="round" />
          <path className="body spots" d="M42 148C64 118 92 168 122 146S158 108 134 100 112 70 150 68h30" fill="none" stroke="#4ade80" strokeWidth="9" strokeLinecap="round" strokeDasharray="2 22" />
          <g className="head">
            <path className="tongue" d="M208 80h18l10-7M226 80l10 7" fill="none" stroke="#fb6b7f" strokeWidth="4" strokeLinecap="round" />
            <ellipse cx="182" cy="70" rx="36" ry="30" fill="#22c58b" />
            {EYES[mood]}
            <path d={mood === 'lost' ? 'M188 86q10 5 18-2' : 'M188 88q10-6 18 0'} fill="none" stroke="#04251a" strokeWidth="3.5" strokeLinecap="round" />
          </g>
          <Extra mood={mood} />
        </svg>
        <p className="oops-code">{code}</p>
        <h1>{title}</h1>
        <p className="muted">{text}</p>
        <div className="oops-actions">{children}</div>
      </div>
    </main>
  );
}
